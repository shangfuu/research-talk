// research-talk · step 1: extract a Hyperframes project into PowerPoint-ready units.
//
// For each scene (sub-composition) of the project, load it standalone in headless Chrome, split it into
// units (text blocks, boxes, images, and "image units" for svg / KaTeX / clipped or rotated pieces), and
// sample its GSAP timeline:
//   - at every click stop: each unit's state (visible? bbox, text, colours, opacity level)
//   - every 0.1 s between stops: when a state starts or ends, so PowerPoint delays follow the original
// Image units are screenshotted in isolation (transparent background) once per distinct state.
//
// Click stops come from the project's slideshow manifest (<script type="application/hyperframes-slideshow+json">)
// when there is one; otherwise ("auto" mode, e.g. a plain Hyperframes video) every hold where the scene stops
// changing for >= minHold seconds becomes a stop, and caption text spoken in each step becomes its note.
//
// usage: node extract.mjs --project <dir> --out <dir> [--config <json>] [--tools <dir>] [--only id,id]
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { createRequire } from "node:module";

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith("--") ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith("--") ? arr[i + 1] : true]] : a), []));
const PROJ = path.resolve(args.project || ".");
const DST = path.resolve(args.out || path.join(PROJ, ".research-talk"));
const CFG = args.config ? JSON.parse(fs.readFileSync(args.config, "utf8")) : {};
const ONLY = args.only ? String(args.only).split(",") : null;

// ---- dependencies: puppeteer-core + a headless Chrome ----
function loadPuppeteer() {
  const tries = [args.tools, PROJ, process.cwd(), path.join(os.homedir(), ".cache/research-talk")].filter(Boolean);
  for (const d of tries) {
    try { return createRequire(path.join(path.resolve(d), "package.json"))("puppeteer-core"); } catch {}
  }
  throw new Error("puppeteer-core not found — run scripts/setup.sh (installs it into ~/.cache/research-talk)");
}
function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const roots = [path.join(os.homedir(), ".cache/hyperframes/chrome"), path.join(os.homedir(), ".cache/research-talk/chrome"), path.join(os.homedir(), ".cache/puppeteer")];
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    const stack = [r];
    while (stack.length) {
      const d = stack.pop();
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) stack.push(p);
        else if (e.name === "chrome-headless-shell" || (e.name === "chrome" && !p.includes("locales"))) return p;
      }
    }
  }
  for (const p of ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"]) if (fs.existsSync(p)) return p;
  throw new Error("no Chrome found — set CHROME=/path/to/chrome or run scripts/setup.sh");
}
const puppeteer = loadPuppeteer();
const CHROME = findChrome();

fs.rmSync(DST, { recursive: true, force: true });
fs.mkdirSync(path.join(DST, "img"), { recursive: true });

// ---- project structure ----
const indexHtml = fs.readFileSync(path.join(PROJ, "index.html"), "utf8");
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
const hosts = [...indexHtml.matchAll(/<div\b[^>]*data-composition-src="[^"]*"[^>]*>/g)].map((m) => attrs(m[0]))
  .map((a) => ({ id: a["data-composition-id"], src: a["data-composition-src"], start: +a["data-start"], dur: +a["data-duration"] }));
const SKIP = new Set(CFG.skip || ["captions"]);
const manifestM = indexHtml.match(/hyperframes-slideshow\+json"?>([\s\S]*?)<\/script>/);
const MODE = manifestM && !CFG.autoStops ? "manifest" : "auto";
const manifest = manifestM ? JSON.parse(manifestM[1]) : null;
const bgM = indexHtml.match(/(?:html,\s*body|body|#ground)\s*\{[^}]*background(?:-color)?:\s*(#[0-9a-fA-F]{6})/);
const BACKGROUND = CFG.background || (bgM ? bgM[1] : "#FFFFFF");

// audio in the root timeline (demo clips etc.)
const audioTags = [...indexHtml.matchAll(/<audio\b[^>]*>/g)].map((m) => attrs(m[0]))
  .map((a) => ({ id: a.id, src: a.src, start: +a["data-start"], dur: +a["data-duration"] }));
const AUDIO = CFG.audio === "all" || (CFG.audio === undefined && MODE === "manifest") ? audioTags
  : Array.isArray(CFG.audio) ? audioTags.filter((a) => CFG.audio.includes(a.id)) : [];

// captions → notes (auto mode)
let captions = [];
const capHost = hosts.find((h) => h.id === (CFG.captions || "captions"));
if (capHost) {
  const ch = fs.readFileSync(path.join(PROJ, capHost.src), "utf8");
  captions = [...ch.matchAll(/<div\b[^>]*data-start="([\d.]+)"[^>]*>([\s\S]*?)<\/div>/g)]
    .map((m) => ({ t: +m[1] + capHost.start, text: m[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() })).filter((c) => c.text);
}

let scenes;
if (MODE === "manifest") {
  scenes = manifest.slides.map((s) => {
    const h = hosts.find((x) => x.id === s.sceneId) || { src: `compositions/${s.sceneId}.html` };
    return { id: s.sceneId, src: h.src, start: s.startTime, dur: +(s.endTime - s.startTime).toFixed(3), fragments: s.fragments };
  });
} else {
  scenes = hosts.filter((h) => !SKIP.has(h.id)).sort((a, b) => a.start - b.start);
}
if (ONLY) scenes = scenes.filter((s) => ONLY.includes(s.id));

// fonts the compositions ask for, from Google Fonts (they are only used to render image units faithfully)
function fontLink(html) {
  const fams = new Set();
  for (const m of html.matchAll(/font(?:-family)?:[^;"]*?(?:\d+(?:px|em|rem)(?:\/[\d.]+)?\s+)?((?:"[^"]+"|[A-Z][\w ]+?)(?:\s*,\s*(?:"[^"]+"|[\w -]+))*)\s*[;}"]/g)) {
    for (const f of m[1].split(",")) {
      const n = f.trim().replace(/["']/g, "");
      if (n && !/^(serif|sans-serif|monospace|cursive|system-ui|inherit|KaTeX.*)$/i.test(n) && /^[A-Z]/.test(n)) fams.add(n);
    }
  }
  if (!fams.size) return "";
  const q = [...fams].map((f) => `family=${f.replace(/ /g, "+")}:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400`).join("&");
  return `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${q}&display=block" />`;
}
function pageFor(sc) {
  const comp = fs.readFileSync(path.join(PROJ, sc.src), "utf8");
  const inner = comp.replace(/^\s*<template[^>]*>/, "").replace(/<\/template>\s*$/, "");
  const gsap = (indexHtml.match(/<script[^>]*src="([^"]*gsap[^"]*)"/) || [])[1] || "https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js";
  return `<!doctype html><html><head><meta charset="utf-8" />${fontLink(comp)}
<script src="${gsap}"></script>
<style>* { margin: 0; padding: 0; box-sizing: border-box; } html, body { width: 1920px; height: 1080px; overflow: hidden; background: transparent; }</style>
<script>window.__timelines = {};</script></head><body>${inner}</body></html>`;
}

// ---------------- in-page helpers (serialised into the page) ----------------
function inPage(cfg) {
  const INLINE = new Set(["SPAN", "B", "I", "EM", "STRONG", "SUP", "SUB", "BR", "U", "S", "A", "SMALL"]);
  const DIM = cfg.dimContainers || [".body-wrap"];
  const isDim = (el) => DIM.some((s) => el.matches && el.matches(s));
  const units = [];
  const visualBox = (cs) => {
    const bg = cs.backgroundColor;
    const hasBg = bg && !/rgba\(.*,\s*0\)$/.test(bg) && bg !== "transparent";
    const bw = ["Top", "Right", "Bottom", "Left"].some((s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== "none");
    return hasBg || bw;
  };
  const hasText = (el) => (el.textContent || "").trim().length > 0;
  function isTextBlock(el) {
    if (!hasText(el)) return false;
    const cs = getComputedStyle(el);
    if ((cs.display.includes("flex") || cs.display.includes("grid")) && el.children.length) return false;
    for (const d of el.querySelectorAll("*")) {
      if (!INLINE.has(d.tagName) || d.id) return false;
      const dd = getComputedStyle(d).display;
      if (dd === "block" || dd.includes("flex") || dd.includes("grid")) return false;
    }
    return true;
  }
  const needsImage = (el) => el.querySelector(".katex, svg, img, canvas") !== null;
  const entryOf = (el) => {
    if ((cfg.type || []).some((s) => el.matches(s))) return "type";  // typewriter: PowerPoint "Appear, by letter"
    for (const [dir, sels] of Object.entries(cfg.wipe || {})) if (sels.some((s) => el.matches(s))) return "wipe-" + dir;
    return "";
  };
  function add(kind, el, extra = {}) {
    const u = { kind, idx: units.length, entry: entryOf(el), ...extra };
    u.el = el;
    units.push(u);
    return u;
  }
  function walk(el) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || el.tagName === "SCRIPT" || el.tagName === "STYLE" || el.tagName === "AUDIO" || el.tagName === "VIDEO") return;
    if (el instanceof SVGElement) { add("image", el, { why: "svg" }); return; }
    if (el.tagName === "IMG") {
      const clipped = cs.clipPath && cs.clipPath !== "none";
      // PowerPoint / PIL cannot place an SVG file as a picture: screenshot it like an inline <svg>
      const svgSrc = /\.svgz?(\?|#|$)|^data:image\/svg/i.test(el.getAttribute("src") || "");
      if (clipped || svgSrc) { add("image", el, { why: clipped ? "clip" : "svg-img" }); return; }
      add("img", el, { why: "", src: el.getAttribute("src"), natural: [el.naturalWidth, el.naturalHeight], pixelated: cs.imageRendering === "pixelated" });
      return;
    }
    if (el.tagName === "CANVAS") { add("image", el, { why: "canvas" }); return; }
    if ((cs.writingMode && cs.writingMode.startsWith("vertical")) || /rotate|matrix\((?!1, 0, 0, 1)/.test(cs.transform) && hasText(el) && !el.children.length) { add("image", el, { why: "rotated" }); return; }
    if (el.classList.contains("katex") || el.classList.contains("katex-display")) { add("image", el, { why: "katex" }); return; }
    if (visualBox(cs)) add("rect", el);
    if (isTextBlock(el) || (hasText(el) && el.children.length && [...el.querySelectorAll("*")].every((d) => INLINE.has(d.tagName) || d.closest(".katex")) && needsImage(el))) {
      if (needsImage(el)) add("image", el, { why: "mixed" });
      else add("text", el);
      return;
    }
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 3 && n.textContent.trim()) {
        const sp = document.createElement("span");
        sp.className = "__anon";
        n.replaceWith(sp);
        sp.appendChild(n);
        add("text", sp);
      }
    }
    for (const c of el.children) if (!c.classList.contains("__anon")) walk(c);
  }
  function runsOf(el) {
    const out = [];
    const supOf = (n) => { for (let p = n; p && p !== el.parentElement; p = p.parentElement) { if (p.tagName === "SUP") return "sup"; if (p.tagName === "SUB") return "sub"; } return ""; };
    (function rec(n) {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) {
          const cs = getComputedStyle(c.parentElement);
          const pre = /^(pre|break-spaces)/.test(cs.whiteSpace) ? "all" : cs.whiteSpace === "pre-line" ? "lines" : "";
          const raw = c.textContent;
          // where the text sits, to restore word gaps made by margins (inline-block word spans) instead of spaces
          const rg = document.createRange(); rg.selectNodeContents(c);
          const rects = [...rg.getClientRects()].filter((r) => r.width > 0);
          const geo = rects.length ? { l: rects[0].left, t: rects[0].top, r: rects[rects.length - 1].right, rt: rects[rects.length - 1].top } : null;
          const lines = pre ? raw.split("\n") : [raw];
          lines.forEach((ln, li) => {
            if (li > 0) out.push({ br: true });
            let t = pre === "all" ? ln.replace(/\t/g, "    ") : ln.replace(/\s+/g, " ");
            if (!t) return;
            if (cs.textTransform === "uppercase") t = t.toUpperCase();
            out.push({ t, pre: !!pre, geo: li === 0 && li === lines.length - 1 ? geo : null, color: cs.color, fw: parseInt(cs.fontWeight), it: cs.fontStyle === "italic", fs: parseFloat(cs.fontSize), ff: cs.fontFamily,
              ul: cs.textDecorationLine.includes("underline"), st: cs.textDecorationLine.includes("line-through"), va: supOf(c), ls: parseFloat(cs.letterSpacing) || 0 });
          });
        } else if (c.nodeType === 1) {
          if (c.tagName === "BR") { out.push({ br: true }); continue; }
          if (getComputedStyle(c).display === "none") continue;
          rec(c);
        }
      }
    })(el);
    for (let i = 1; i < out.length; i++) {
      const a = out[i - 1], b = out[i];
      if (a.br || b.br || !a.geo || !b.geo || /\s$/.test(a.t) || /^\s/.test(b.t)) continue;
      const fs = Math.max(a.fs, b.fs);
      if (Math.abs(a.geo.rt - b.geo.t) < fs * 0.5 && b.geo.l - a.geo.r > fs * 0.15) a.t += " ";
    }
    for (let i = 0; i < out.length; i++) {
      const r = out[i];
      if (r.br) continue;
      if (!r.pre && (i === 0 || out[i - 1].br)) r.t = r.t.replace(/^\s+/, "");
      if (!r.pre && (i === out.length - 1 || out[i + 1].br)) r.t = r.t.replace(/\s+$/, "");
      delete r.geo; delete r.pre;
    }
    return out.filter((r) => r.br || r.t.length);
  }
  function effOpacity(el) {
    let o = 1;
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      if (isDim(p)) continue;
      const cs = getComputedStyle(p);
      if (cs.visibility === "hidden" || cs.display === "none") return 0;
      o *= parseFloat(cs.opacity);
    }
    return o;
  }
  const lvl = (o) => (o >= 0.97 ? 1 : Math.round(o * 20) / 20);
  // ancestors' clip-path: inset(...) (a container wiped open): returns [visible rect, the ancestors' clip window], each [x0,y0,x1,y1]
  function clipOf(el) {
    const b = el.getBoundingClientRect();
    let vis = [b.left, b.top, b.right, b.bottom], win = [-1e5, -1e5, 1e5, 1e5];
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const m = (getComputedStyle(p).clipPath || "").match(/^inset\(([^)]*)\)/);
      if (!m) continue;
      const pb = p.getBoundingClientRect();
      const v = m[1].split(/\s+round\s+/)[0].trim().split(/\s+/);
      const q = [v[0], v[1] ?? v[0], v[2] ?? v[0], v[3] ?? v[1] ?? v[0]];
      const val = (x, size) => (x.endsWith("%") ? (parseFloat(x) / 100) * size : parseFloat(x) || 0);
      const w = [pb.left + val(q[3], pb.width), pb.top + val(q[0], pb.height), pb.right - val(q[1], pb.width), pb.bottom - val(q[2], pb.height)];
      win = [Math.max(win[0], w[0]), Math.max(win[1], w[1]), Math.min(win[2], w[2]), Math.min(win[3], w[3])];
    }
    vis = [Math.max(vis[0], win[0]), Math.max(vis[1], win[1]), Math.min(vis[2], win[2]), Math.min(vis[3], win[3])];
    return [vis, win];
  }
  // per-sample geometry for entrance analysis: [opacity, raw box x,y,w,h, visible-after-clip x0,y0,x1,y1, clip window x0,y0,x1,y1]
  function geo(u) {
    const b = bboxOf(u), [vis, win] = clipOf(u.el);
    return [+effOpacity(u.el).toFixed(2), ...b, ...vis, ...win].map((x, i) => (i ? Math.round(x) : x));
  }
  function bboxOf(u) {
    const b = u.el.getBoundingClientRect();
    if (u.kind === "text") {
      const cs = getComputedStyle(u.el);
      const pl = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), pr = parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth);
      const pt = parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth), pb = parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth);
      return [b.left + pl, b.top + pt, b.width - pl - pr, b.height - pt - pb];
    }
    return [b.left, b.top, b.width, b.height];
  }
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }
  function sig(u) {
    const o = effOpacity(u.el);
    if (o < 0.03) return null;
    const bb = bboxOf(u).map(Math.round);
    if (bb[2] < 1 || bb[3] < 1 || bb[0] > 1920 || bb[1] > 1080 || bb[0] + bb[2] < 0 || bb[1] + bb[3] < 0) return null;
    const [cv] = clipOf(u.el);
    if (cv[2] - cv[0] < 1 || cv[3] - cv[1] < 1) return null;  // wiped shut by an ancestor's clip-path
    let content = "";
    if (u.kind === "text") content = u.el.textContent;
    else if (u.kind === "rect") { const cs = getComputedStyle(u.el); content = cs.backgroundColor + cs.borderTopColor + cs.borderLeftColor; }
    else if (u.kind === "image") content = u.why === "clip" ? getComputedStyle(u.el).clipPath : hashStr(u.el.outerHTML);
    else if (u.kind === "img") content = u.el.currentSrc || u.el.getAttribute("src") || "";  // a swapped src is a new state
    return `${lvl(o)}|${bb.join(",")}|${content}`;
  }
  function detail(u) {
    const el = u.el, cs = getComputedStyle(el);
    const d = { bbox: bboxOf(u), opacity: lvl(effOpacity(el)) };
    if (u.kind === "text") {
      d.runs = runsOf(el);
      d.align = cs.textAlign;
      d.lh = cs.lineHeight === "normal" ? 1.2 * parseFloat(cs.fontSize) : parseFloat(cs.lineHeight);
      d.fs = parseFloat(cs.fontSize);
      const par = el.parentElement ? getComputedStyle(el.parentElement) : null;
      d.flexCenter = cs.display.includes("flex") && cs.alignItems === "center";
      d.justify = cs.display.includes("flex") ? cs.justifyContent : "";
      d.parentCenter = !!(par && par.display.includes("flex") && par.alignItems === "center");
    } else if (u.kind === "rect") {
      d.bg = cs.backgroundColor;
      d.radius = parseFloat(cs.borderTopLeftRadius) || 0;
      d.borders = ["Top", "Right", "Bottom", "Left"].map((s) => ({ w: parseFloat(cs[`border${s}Width`]) || 0, c: cs[`border${s}Color`], st: cs[`border${s}Style`] }));
    } else if (u.kind === "img") {
      d.src = u.src; d.natural = u.natural; d.pixelated = u.pixelated;
    }
    return d;
  }
  window.__x = { units, walk, sig, detail, isDim, geo };
}

// screenshot one image unit in isolation (transparent background) → d.png, d.bbox
async function shoot(page, ui, d) {
    await page.evaluate((ui) => {
      const el = window.__x.units[ui].el;
      for (let p = el; p && p !== document.body; p = p.parentElement) p.setAttribute("data-iso", "anc");
      el.setAttribute("data-iso", "me");
      let s = document.getElementById("__iso");
      if (!s) { s = document.createElement("style"); s.id = "__iso"; document.head.appendChild(s); }
      s.textContent = `body * { visibility: hidden !important; } [data-iso="me"], [data-iso="me"] * { visibility: visible !important; }
        [data-iso] { opacity: 1 !important; filter: none !important; }`;
    }, ui);
    const [x, y, w, h] = d.bbox;
    const clip = { x: Math.max(0, x - 2), y: Math.max(0, y - 2), width: Math.min(1920 - Math.max(0, x - 2), w + 4), height: Math.min(1080 - Math.max(0, y - 2), h + 4) };
    const buf = await page.screenshot({ clip, omitBackground: true, type: "png" });
    // blank (e.g. an svg whose paths are not drawn yet): next to no clearly visible pixels — anti-aliasing specks of an
    // undrawn dashed path do not count
    d.blank = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = "data:image/png;base64," + b64; await im.decode();
      const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
      const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, 0, 0);
      const a = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0; for (let i = 3; i < a.length; i += 4) if (a[i] > 64) n++;
      return n < Math.max(40, c.width * c.height * 2e-5);
    }, buf.toString("base64"));
    const name = crypto.createHash("sha1").update(buf).digest("hex").slice(0, 16) + ".png";
    fs.writeFileSync(path.join(DST, "img", name), buf);
    d.png = name;
    d.bbox = [clip.x, clip.y, clip.width, clip.height];
    await page.evaluate(() => { document.getElementById("__iso").textContent = ""; document.querySelectorAll("[data-iso]").forEach((n) => n.removeAttribute("data-iso")); });
}

// root "chrome": elements of index.html outside every scene (a running header, a logo, a rule) drawn
// under / over all scenes. The root timeline is seeked to each scene's last stop, and whatever chrome is
// visible then goes on that scene's pages, unanimated. Off with "chrome": false.
async function openChrome(browser) {
  const none = { at: async () => ({ below: [], above: [] }), close: async () => {} };
  if (CFG.chrome === false) return none;
  const html = indexHtml.replace(/<audio\b[^>]*>[\s\S]*?<\/audio>/g, "")
    .replace(/<head>/i, "<head><script>window.__timelines = window.__timelines || {};</script>");
  const file = path.join(PROJ, "__research_talk_chrome.html");
  fs.writeFileSync(file, html);
  const page = await browser.newPage();
  const close = async () => { await page.close(); fs.rmSync(file, { force: true }); };
  try {
    await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 2 });
    await page.goto("file://" + file, { waitUntil: "networkidle0", timeout: 60000 });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(inPage, CFG);
    const found = await page.evaluate(() => {
      const root = document.querySelector("[data-composition-id]");
      if (!root) return [];
      const kids = [...root.children];
      const firstHost = kids.findIndex((c) => c.hasAttribute("data-composition-src"));
      // stacking against the scene hosts: z-index first, DOM order on a tie
      const z = (e) => { const v = parseInt(getComputedStyle(e).zIndex); return isNaN(v) ? 0 : v; };
      const hostZ = firstHost >= 0 ? z(kids[firstHost]) : 0;
      const layerOf = (c, i) => (firstHost < 0 ? "above" : z(c) !== hostZ ? (z(c) > hostZ ? "above" : "below") : i < firstHost ? "below" : "above");
      const res = [];
      kids.forEach((c, i) => {
        if (c.hasAttribute("data-composition-src") || ["AUDIO", "VIDEO", "SCRIPT", "TEMPLATE"].includes(c.tagName)) return;
        const n0 = window.__x.units.length;
        window.__x.walk(c);
        for (let ui = n0; ui < window.__x.units.length; ui++) {
          const u = window.__x.units[ui];
          res.push({ ui, layer: layerOf(c, i), kind: u.kind, why: u.why || "", entry: u.entry, tag: u.el.tagName,
            id: u.el.id || "", cls: (u.el.className && u.el.className.baseVal !== undefined ? u.el.className.baseVal : u.el.className) || "", inTk: false });
        }
      });
      return res;
    });
    if (!found.length) { await close(); return none; }
    const rootId = await page.evaluate(() => (document.querySelector("[data-composition-id]") || {}).getAttribute?.("data-composition-id"));
    const ground = `rgb(${parseInt(BACKGROUND.slice(1, 3), 16)},${parseInt(BACKGROUND.slice(3, 5), 16)},${parseInt(BACKGROUND.slice(5, 7), 16)})`;
    const shots = new Map();  // image units: one screenshot per distinct state
    const at = async (t) => {
      const ds = await page.evaluate((rootId, t, uis, ground) => {
        const tl = window.__timelines && (window.__timelines[rootId] || window.__timelines.main);
        if (tl) tl.seek(t, false);
        return uis.map((ui) => {
          const u = window.__x.units[ui], g = window.__x.sig(u);
          if (!g) return null;
          const d = window.__x.detail(u), [x, y, w, h] = d.bbox;
          if (u.kind === "rect" && x <= 1 && y <= 1 && w >= 1918 && h >= 1078 && d.bg.replace(/\s/g, "") === ground) return null; // the page ground itself
          return { g, d };
        });
      }, rootId, t, found.map((f) => f.ui), ground);
      const out = { below: [], above: [] };
      for (let i = 0; i < found.length; i++) {
        if (!ds[i]) continue;
        const { ui, layer, ...u } = found[i];
        let d = ds[i].d;
        if (u.kind === "image") {
          const key = ui + "¦" + ds[i].g;
          if (!shots.has(key)) { await shoot(page, ui, d); shots.set(key, d); }
          d = shots.get(key);
        }
        out[layer].push({ ...u, chrome: true, d: JSON.parse(JSON.stringify(d)) });
      }
      return out;
    };
    process.stdout.write(`chrome: ${found.map((f) => `${f.id || f.cls || f.kind} (${f.layer})`).join(", ")}\n`);
    return { at, close };
  } catch (e) { await close(); throw e; }
}

// ---------------- driver ----------------
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--allow-file-access-from-files", "--no-sandbox", "--font-render-hinting=none"] });
const result = { mode: MODE, background: BACKGROUND, project: PROJ, slides: [] };
try {
  const chrome = await openChrome(browser);
  const chromeUnits = (list, n, ui) => list.map(({ d, ...u }) => ({ ...u, ui, states: [{ from: 0, to: n - 1, d, delayIn: 0 }] }));
  for (const sc of scenes) {
    const id = sc.id;
    const file = path.join(PROJ, `__research_talk_${id}.html`);
    fs.writeFileSync(file, pageFor(sc));
    const page = await browser.newPage();
    try {
      await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 2 });
      await page.goto("file://" + file, { waitUntil: "networkidle0", timeout: 60000 });
      await page.evaluate(() => document.fonts.ready);
      // pages that build themselves asynchronously (e.g. a single-page stage) expose a promise here
      await page.evaluate(() => window.__pptxReady || true);
      await page.waitForFunction((id) => !!(window.__timelines && window.__timelines[id]), { timeout: 60000 }, sc.id);
      await page.evaluate(inPage, CFG);
      const D = sc.dur;
      // structure (time-invariant): walk the scene root at a late, still-visible moment
      const meta = await page.evaluate((id, t) => {
        const tl = window.__timelines[id];
        if (!tl) throw new Error(`no timeline registered for ${id}`);
        tl.seek(t, false);
        const root = document.querySelector(`[data-composition-id="${id}"]`) || document.body;
        window.__x.walk(root);
        return { n: window.__x.units.length, hasDim: [...document.querySelectorAll("*")].some((e) => window.__x.isDim(e)),
          units: window.__x.units.map((u) => ({ kind: u.kind, why: u.why || "", entry: u.entry, tag: u.el.tagName, id: u.el.id || "",
            cls: (u.el.className && u.el.className.baseVal !== undefined ? u.el.className.baseVal : u.el.className) || "", inTk: !!u.el.closest(".tk, [data-pptx-front]") })) };
      }, id, Math.max(0, (sc.fragments ? sc.fragments[sc.fragments.length - 1] - sc.start : D - 0.6)));

      const sample = (grid) => page.evaluate((id, grid) => {
        const tl = window.__timelines[id];
        const dims = [...document.querySelectorAll("*")].filter((e) => window.__x.isDim(e));
        return grid.map((t) => {
          tl.seek(t, false);
          return { t, sig: window.__x.units.map((u) => window.__x.sig(u)), geo: window.__x.units.map((u) => window.__x.geo(u)), body: dims.length ? Math.min(...dims.map((e) => parseFloat(getComputedStyle(e).opacity))) : 1 };
        });
      }, id, grid);

      let stops, samples;
      if (MODE === "manifest") {
        stops = sc.fragments.map((f) => +(f - sc.start).toFixed(3));
        const grid = [];
        for (let t = 0; t <= stops[stops.length - 1] + 1e-6; t += 0.1) grid.push(+t.toFixed(3));
        for (const s of stops) if (!grid.includes(s)) grid.push(s);
        grid.sort((a, b) => a - b);
        samples = await sample(grid);
      } else {
        // auto: a stop wherever the scene holds still for minHold seconds
        const minHold = (CFG.autoStops && CFG.autoStops.minHold) || 0.8;
        const grid = [];
        for (let t = 0; t <= D - 0.05; t += 0.1) grid.push(+t.toFixed(3));
        samples = await sample(grid);
        const key = (s) => s.sig.join("¦");
        stops = [];
        let runStart = 0;
        for (let i = 1; i <= samples.length; i++) {
          if (i === samples.length || key(samples[i]) !== key(samples[i - 1])) {
            const a = samples[runStart], b = samples[i - 1];
            const visible = a.sig.some((x) => x !== null);
            if (visible && b.t - a.t >= minHold - 1e-6) {
              const prev = stops.length ? samples.find((x) => x.t === stops[stops.length - 1]) : null;
              if (!prev || key(prev) !== key(a)) stops.push(a.t);
            }
            runStart = i;
          }
        }
        if (!stops.length) stops = [samples[samples.length - 1].t];
      }
      const at = (t) => samples.find((s) => Math.abs(s.t - t) < 1e-6);
      // how a unit comes in, read off the source tween: wiped open by an ancestor clip-path, growing from an edge
      // (scaleX/scaleY 0→1: bars), or scaling in around its centre (zoom). null = plain fade.
      function autoEntry(ui, tIn, segB) {
        const j = samples.findIndex((x) => Math.abs(x.t - tIn) < 1e-6);
        if (j < 1 || samples[j - 1].sig[ui] !== null) return null;
        const G = (x) => { const g = x.geo[ui]; return { o: g[0], x: g[1], y: g[2], w: g[3], h: g[4], vis: g.slice(5, 9), win: g.slice(9, 13) }; };
        const b = G(samples[j - 1]), f = G(at(segB) || samples[j]);
        const near = (a, c, tol = 3) => Math.abs(a - c) <= tol;
        // duration: until the unit stops changing shape (or is fully revealed), from the last invisible sample
        const settle = (done) => { for (let k = j; k < samples.length && samples[k].t <= segB + 1e-6; k++) if (done(G(samples[k]))) return +Math.min(2, Math.max(0.25, samples[k].t - samples[j - 1].t)).toFixed(2); return 0.5; };
        if (b.o >= 0.03 && b.w >= 1 && b.h >= 1 && (b.vis[2] - b.vis[0] < 1 || b.vis[3] - b.vis[1] < 1)) {
          // clip reveal: from the side where the clip window sat while the unit was hidden
          const [l, t, r, bo] = [b.x, b.y, b.x + b.w, b.y + b.h], w = b.win;
          const dir = w[2] <= l + 1 ? "wipeLeft" : w[0] >= r - 1 ? "wipeRight" : w[3] <= t + 1 ? "wipeDown" : w[1] >= bo - 1 ? "wipeUp" : null;
          if (!dir) return null;
          return { autoEntry: dir, entryDur: settle((g) => g.vis[2] - g.vis[0] >= g.w - 1 && g.vis[3] - g.vis[1] >= g.h - 1) };
        }
        if (!(f.w > 4 && f.h > 4)) return null;
        const rw = b.w / f.w, rh = b.h / f.h;
        const sameSize = (g) => near(g.w, f.w, 2) && near(g.h, f.h, 2);
        if (rw < 0.6 && near(rh, 1, 0.1)) {
          const dir = near(b.x, f.x) ? "wipeLeft" : near(b.x + b.w, f.x + f.w) ? "wipeRight" : null;
          return dir && { autoEntry: dir, entryDur: settle(sameSize) };
        }
        if (rh < 0.6 && near(rw, 1, 0.1)) {
          const dir = near(b.y + b.h, f.y + f.h) ? "wipeUp" : near(b.y, f.y) ? "wipeDown" : null;
          return dir && { autoEntry: dir, entryDur: settle(sameSize) };
        }
        const cx = (g) => g.x + g.w / 2, cy = (g) => g.y + g.h / 2;
        if (b.w >= 1 && near(rw, rh, 0.08) && (rw < 0.8 || rw > 1.2) && near(cx(b), cx(f), Math.max(4, f.w * 0.05)) && near(cy(b), cy(f), Math.max(4, f.h * 0.05)))
          return { autoEntry: "zoom", zoomFrom: +Math.min(4, Math.max(0.05, rw)).toFixed(2), entryDur: settle(sameSize) };
        return null;
      }

      const units = [];
      for (let ui = 0; ui < meta.n; ui++) {
        const states = [];
        let cur = null;
        stops.forEach((s, k) => {
          const g = at(s).sig[ui];
          if (cur && cur.sig === g) { cur.to = k; return; }
          cur = g ? { sig: g, from: k, to: k } : null;
          if (cur) states.push(cur);
        });
        for (const st of states) {
          const segA = st.from === 0 ? 0 : stops[st.from - 1], segB = stops[st.from];
          const prevSig = st.from === 0 ? null : at(segA).sig[ui];
          let tIn = segB;
          for (const x of samples) { if (x.t > segA + 1e-6 && x.t <= segB + 1e-6 && x.sig[ui] !== prevSig && x.sig[ui] !== null) { tIn = x.t; break; } }
          st.delayIn = +Math.max(0, tIn - segA - 0.1).toFixed(2);
          st.tIn = tIn;
          const ae = autoEntry(ui, tIn, segB);
          if (ae) Object.assign(st, ae);
          if (st.to < stops.length - 1) {
            const eA = stops[st.to], eB = stops[st.to + 1];
            let tOut = eB;
            for (const x of samples) { if (x.t > eA + 1e-6 && x.t <= eB + 1e-6 && x.sig[ui] !== st.sig) { tOut = x.t; break; } }
            st.delayOut = +Math.max(0, tOut - eA - 0.1).toFixed(2);
            st.exitAt = st.to + 1;
          }
        }
        // movement inside a step (a highlight sweeping, a card sliding): straight motion paths
        const parse = (g) => { if (!g) return null; const i = g.indexOf("|"), j = g.indexOf("|", i + 1); const bb = g.slice(i + 1, j).split(",").map(Number); return { o: +g.slice(0, i), x: bb[0], y: bb[1], w: bb[2], h: bb[3], c: g.slice(j + 1) }; };
        const MINMOVE = (CFG.motion && CFG.motion.minPx) || 20;
        if (!(CFG.motion && CFG.motion.off)) stops.forEach((segB, k) => {
          const segA = k === 0 ? 0 : stops[k - 1];
          const vis = samples.filter((x) => x.t > segA + 1e-6 && x.t <= segB + 1e-6 && x.sig[ui]).map((x) => ({ t: x.t, ...parse(x.sig[ui]) }));
          if (vis.length < 3) return;
          const p0 = vis[0], p1 = vis[vis.length - 1];
          if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < MINMOVE) return;
          if (vis.some((v) => Math.abs(v.w - p0.w) > 2 || Math.abs(v.h - p0.h) > 2)) return; // resizing, not a pure move
          const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 3;
          let i0 = 0; while (i0 + 1 < vis.length && near(vis[i0 + 1], p0)) i0++;
          let i1 = vis.length - 1; while (i1 - 1 > i0 && near(vis[i1 - 1], p1)) i1--;
          // a move that happens while some text is counting is layout reflow (a number growing wider), not a motion
          const reflow = samples.some((x, j) => j > 0 && x.t > vis[i0].t && x.t <= vis[i1].t + 1e-6 && meta.units.some((mu, q) => mu.kind === "text" && q !== ui &&
            x.sig[q] && samples[j - 1].sig[q] && parse(x.sig[q]).c !== parse(samples[j - 1].sig[q]).c));
          if (reflow) return;
          const mv = { delay: +Math.max(0, vis[i0].t - segA).toFixed(2), dur: +Math.max(0.1, vis[i1].t - vis[i0].t - 0.1).toFixed(2), dx: p1.x - p0.x, dy: p1.y - p0.y };
          const endState = states.find((st) => st.from === k);
          if (endState && segB === p1.t) {
            endState.motion = mv;
            const prev = states.find((st) => st.to === k - 1 && st.exitAt === k);
            const pp = prev && parse(prev.sig);
            if (pp && near(pp, p0) && Math.abs(pp.w - p0.w) <= 2 && Math.abs(pp.h - p0.h) <= 2) {
              // the shape that sat there slides on: hand over without a cross-fade
              prev.exitKind = "vanish"; prev.delayOut = mv.delay;
              endState.entryKind = "appear"; endState.delayIn = mv.delay;
            }
          } else if (!endState && p1.t < segB) {
            // visible only inside this step: appears, moves, leaves before the stop
            const best = vis.slice(0, i0 + 1).reduce((a, b) => (b.o >= a.o ? b : a));
            states.push({ sig: best.c, from: k, to: k, transient: true, tDetail: best.t, exitAt: k,
              delayIn: +Math.max(0, p0.t - segA - 0.1).toFixed(2), delayOut: +Math.max(0, p1.t - segA - 0.15).toFixed(2), motion: mv });
          }
        });
        states.sort((a, b) => a.from - b.from);
        if (!states.length) continue;
        units.push({ ui, ...meta.units[ui], states });
      }

      const detailAt = (t, ui) => page.evaluate((id, t, ui) => { window.__timelines[id].seek(t, false); return window.__x.detail(window.__x.units[ui]); }, id, t, ui);
      for (const u of units) {
        if (u.kind === "image") {
          // an image unit can be "visible" long before it shows anything (paths drawn in with stroke-dashoffset):
          // drop states that render blank, and start an entrance at the first moment something is drawn
          for (const [si, st] of u.states.entries()) {
            const prevBlank = si > 0 && u.states[si - 1].blankState;
            if (st.transient || st.tIn === undefined || (st.from > 0 && !prevBlank && at(stops[st.from - 1]).sig[u.ui] !== null)) continue;
            const segA = st.from === 0 ? 0 : stops[st.from - 1], segB = stops[st.from];
            const changes = samples.filter((x, k) => x.t >= st.tIn - 1e-6 && x.t <= segB + 1e-6 && k > 0 && x.sig[u.ui] !== samples[k - 1].sig[u.ui]).map((x) => x.t);
            for (const t of changes) {
              const d = await detailAt(t, u.ui);
              await shoot(page, u.ui, d);
              if (!d.blank) { if (t > st.tIn + 1e-6) { st.tIn = t; st.delayIn = +Math.max(0, t - segA - 0.1).toFixed(2); delete st.autoEntry; } break; }
            }
            const d = await detailAt(st.tDetail ?? stops[st.from], u.ui);
            await shoot(page, u.ui, d);
            st.blankState = d.blank;
          }
          u.states = u.states.filter((st) => !st.blankState);
        }
        for (const st of u.states) {
          st.d = await detailAt(st.tDetail ?? stops[st.from], u.ui);
          if (u.kind === "image") await shoot(page, u.ui, st.d);
          if (st.motion && !st.transient) { st.d.bbox[0] -= st.motion.dx; st.d.bbox[1] -= st.motion.dy; } // placed where the move starts
          delete st.sig;
        }
      }

      // the "step back" overlay: when a dim container (e.g. .body-wrap behind a takeaway) fades
      let overlay = null;
      if (meta.hasDim) {
        const k = stops.findIndex((s) => at(s).body < 0.5);
        if (k >= 0) {
          const segA = k === 0 ? 0 : stops[k - 1];
          const x = samples.find((x) => x.t > segA && x.body < 0.95);
          const front = units.filter((u) => u.inTk).map((u) => u.ui);
          overlay = { stop: k, delay: +Math.max(0, (x ? x.t : stops[k]) - segA - 0.1).toFixed(2), beforeUnit: front.length ? Math.min(...front) : Infinity,
            opacity: +(1 - Math.min(...stops.slice(k).map((s) => at(s).body))).toFixed(2) };
        }
      }
      // audio clips that start inside this scene
      const audio = AUDIO.filter((a) => a.start >= sc.start - 1e-6 && a.start < sc.start + D)
        .map((a) => ({ id: a.id, src: path.join(PROJ, a.src), start: +(a.start - sc.start).toFixed(3), dur: a.dur }));
      // notes: captions that start in each step (auto mode)
      const notes = stops.map((s, k) => {
        const a = sc.start + (k === 0 ? 0 : stops[k - 1]), b = sc.start + s;
        return captions.filter((c) => c.t >= a - 0.05 && c.t < b + 0.05).map((c) => c.text).join(" ");
      });
      const ch = await chrome.at(sc.start + stops[stops.length - 1]);
      units.unshift(...chromeUnits(ch.below, stops.length, -1));
      units.push(...chromeUnits(ch.above, stops.length, 1e9));
      if (ch.below.length + ch.above.length) process.stdout.write(`  + chrome ${[...ch.below, ...ch.above].map((u) => u.id || u.cls || u.kind).join(", ")}\n`);
      result.slides.push({ id, stops, D, units, overlay, audio, notes });
      process.stdout.write(`${id}: ${stops.length} stops, ${units.length} units, ${units.reduce((a, u) => a + u.states.length, 0)} states\n`);
    } finally {
      await page.close();
      fs.rmSync(file, { force: true });
    }
  }
  await chrome.close();
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(DST, "extract.json"), JSON.stringify(result, null, 1));
console.log(`mode ${MODE} · ${result.slides.length} scenes → ${path.join(DST, "extract.json")}`);
