// brag-studio shared helpers: the runs folder, project parsing, scene pages, baking edits into a project copy.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { cssFor } from "../ui/edits-css.js";

export const HERE = path.dirname(new URL(import.meta.url).pathname);
export const UI_DIR = path.resolve(HERE, "../ui");

// ---------------- args ----------------
export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v.startsWith("--")) {
      const n = argv[i + 1];
      if (n !== undefined && !n.startsWith("--")) { out[v.slice(2)] = n; i++; } else out[v.slice(2)] = true;
    } else out._.push(v);
  }
  return out;
}

// ---------------- json files ----------------
export const readJSON = (f, dflt = null) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return dflt; } };
export function writeJSON(f, v) {
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 1));
  fs.renameSync(tmp, f);
}

// ---------------- runs folder ----------------
// <runs>/studio.json             project path, pptx config, render command
// <runs>/draft.json              what the editor is working on (base version + edits + prompts)
// <runs>/vNNN/request.json       a run: base version, edits, prompts, options
// <runs>/vNNN/status.json        queued | claimed | working | done | failed, step, log, outputs
// <runs>/vNNN/project/           the source for this version (base copy + the agent's prompt changes)
// <runs>/vNNN/baked/             project + edits applied (what is rendered); out/ holds brag.mp4 / deck.pptx
export function findRuns(args) {
  if (args.runs) return path.resolve(args.runs);
  if (args.project) return path.join(path.dirname(path.resolve(args.project)), "brag-studio");
  let d = process.cwd();
  for (;;) {
    if (fs.existsSync(path.join(d, "studio.json"))) return d;
    if (fs.existsSync(path.join(d, "brag-studio", "studio.json"))) return path.join(d, "brag-studio");
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  throw new Error("no runs folder found — pass --runs <dir> (the folder serve.mjs printed)");
}

export const runIds = (runs) => fs.existsSync(runs)
  ? fs.readdirSync(runs).filter((n) => /^v\d{3,}$/.test(n)).sort() : [];
export const nextRunId = (runs) => {
  const ids = runIds(runs);
  const n = ids.length ? parseInt(ids[ids.length - 1].slice(1), 10) + 1 : 0;
  return `v${String(n).padStart(3, "0")}`;
};

export function setStatus(runs, id, patch, logMsg) {
  const f = path.join(runs, id, "status.json");
  const st = readJSON(f, { state: "queued", log: [] });
  Object.assign(st, patch, { updated: new Date().toISOString() });
  if (logMsg) st.log = [...(st.log || []), { t: new Date().toISOString(), msg: logMsg }];
  writeJSON(f, st);
  return st;
}

// ---------------- project ----------------
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
const MANIFEST_RE = /<script[^>]*type="application\/hyperframes-slideshow\+json"[^>]*>([\s\S]*?)<\/script>/;

export function readProject(dir) {
  const indexHtml = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  const hosts = [...indexHtml.matchAll(/<div\b[^>]*data-composition-src="[^"]*"[^>]*>/g)].map((m) => attrs(m[0]))
    .map((a) => ({ id: a["data-composition-id"], src: a["data-composition-src"], start: +a["data-start"], dur: +a["data-duration"] }));
  const mm = indexHtml.match(MANIFEST_RE);
  const manifest = mm ? JSON.parse(mm[1]) : null;
  let scenes;
  if (manifest) {
    scenes = manifest.slides.map((s) => {
      const h = hosts.find((x) => x.id === s.sceneId) || { src: `compositions/${s.sceneId}.html` };
      return { id: s.sceneId, src: h.src, start: s.startTime, dur: +(s.endTime - s.startTime).toFixed(3), stops: s.fragments };
    });
  } else {
    // no slideshow manifest: one stop at the end of every scene to start with; the editor adds more
    scenes = hosts.filter((h) => h.id !== "captions").sort((a, b) => a.start - b.start)
      .map((h) => ({ ...h, stops: [+(h.start + Math.max(0, h.dur - 0.5)).toFixed(3)] }));
  }
  const bgM = indexHtml.match(/(?:^|[\s,}])(?:html|body|#ground)\b[^{}]*\{[^}]*background(?:-color)?:\s*(#[0-9a-fA-F]{3,8})/);
  const gsap = (indexHtml.match(/<script[^>]*src="([^"]*gsap[^"]*)"/) || [])[1] || "https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js";
  return { dir, indexHtml, hosts, manifest, scenes, background: bgM ? bgM[1] : "#000000", gsap };
}

// one scene on its own page, the way brag-pptx loads it (template content + gsap + window.__timelines)
export function scenePage(proj, scene, { base = "", head = "" } = {}) {
  const sc = proj.scenes.find((s) => s.id === scene);
  if (!sc) throw new Error(`unknown scene ${scene}`);
  const comp = fs.readFileSync(path.join(proj.dir, sc.src), "utf8");
  const inner = comp.replace(/^\s*<template[^>]*>/, "").replace(/<\/template>\s*$/, "");
  return `<!doctype html><html><head><meta charset="utf-8" />${base ? `<base href="${base}" />` : ""}
<script src="${proj.gsap}"></script>
<style>* { margin: 0; padding: 0; box-sizing: border-box; } html, body { width: 1920px; height: 1080px; overflow: hidden; background: ${proj.background}; }</style>
<script>window.__timelines = {};</script>${head}</head><body>${inner}</body></html>`;
}

// notes from the pptx config: {sceneId: [note per stop]} (narration.json-style notes are left to brag-pptx)
export function baseNotes(proj, cfg) {
  if (!cfg || typeof cfg.notes !== "string") return {};
  const j = readJSON(path.resolve(proj.dir, cfg.notes), {});
  return j && !Array.isArray(j.scenes) ? j : {};
}

// ---------------- copy / bake ----------------
export function copyDir(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true, filter: (p) => !/(^|\/)(\.DS_Store|__brag_pptx_[^/]*|\.studio-[^/]*)$/.test(p) });
}

// baked/ = project/ + edits: CSS appended to each composition, stops written into the slideshow manifest,
// notes + page splits into the pptx config. Returns the pptx config path for brag-pptx.
export function bake(runs, id) {
  const req = readJSON(path.join(runs, id, "request.json"));
  const studio = readJSON(path.join(runs, "studio.json"));
  const src = path.join(runs, id, "project"), dst = path.join(runs, id, "baked");
  copyDir(src, dst);
  const proj = readProject(dst);
  const edits = req.edits || {};

  for (const sc of proj.scenes) {
    const css = cssFor(edits, sc.id);
    if (!css) continue;
    const f = path.join(dst, sc.src);
    let html = fs.readFileSync(f, "utf8");
    const tag = `<style data-brag-studio>\n${css}</style>\n`;
    html = /<\/template>\s*$/.test(html) ? html.replace(/<\/template>\s*$/, `${tag}</template>\n`) : html + tag;
    fs.writeFileSync(f, html);
  }

  // slideshow manifest with the edited stops
  const slides = proj.scenes.map((sc) => {
    const end = +(sc.start + sc.dur).toFixed(3);
    const stops = ((edits.stops && edits.stops[sc.id]) || sc.stops).map(Number).filter((t) => t > sc.start && t <= end + 1e-6).sort((a, b) => a - b);
    return { sceneId: sc.id, startTime: sc.start, endTime: end, fragments: stops.length ? stops : [end] };
  });
  const json = JSON.stringify({ version: 1, slides });
  let index = proj.indexHtml;
  index = MANIFEST_RE.test(index)
    ? index.replace(MANIFEST_RE, () => `<script type="application/hyperframes-slideshow+json">${json}</script>`)
    : index.replace(/<\/head>/i, () => `<script type="application/hyperframes-slideshow+json">${json}</script>\n</head>`);
  fs.writeFileSync(path.join(dst, "index.html"), index);

  // pptx config: the project's config + edited notes + page splits
  const cfg = { ...(studio.config || {}) };
  const notes = baseNotes(proj, cfg);
  for (const [sid, arr] of Object.entries(edits.notes || {})) {
    const cur = [...(notes[sid] || [])];
    arr.forEach((n, i) => { if (n != null) cur[i] = n; });
    notes[sid] = cur;
  }
  if (Object.keys(notes).length) { writeJSON(path.join(dst, "studio-notes.json"), notes); cfg.notes = "studio-notes.json"; }
  if (edits.splits) cfg.splits = { ...(cfg.splits || {}), ...edits.splits };
  const cfgFile = path.join(runs, id, "pptx.config.json");
  writeJSON(cfgFile, cfg);
  return { dst, cfgFile, proj };
}

// ---------------- headless chrome (shared with brag-pptx: ~/.cache/brag-pptx) ----------------
export function loadPuppeteer(dirs = []) {
  for (const d of [...dirs, process.cwd(), path.join(os.homedir(), ".cache/brag-pptx")]) {
    try { return createRequire(path.join(path.resolve(d), "package.json"))("puppeteer-core"); } catch {}
  }
  return null;
}
export function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  for (const r of [path.join(os.homedir(), ".cache/hyperframes/chrome"), path.join(os.homedir(), ".cache/brag-pptx/chrome"), path.join(os.homedir(), ".cache/puppeteer")]) {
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
  for (const p of ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]) if (fs.existsSync(p)) return p;
  return null;
}

// brag-pptx scripts: sibling skill folder, or $BRAG_PPTX
export function bragPptxDir() {
  for (const d of [process.env.BRAG_PPTX, path.resolve(HERE, "../../brag-pptx/scripts"), path.join(os.homedir(), ".claude/skills/brag-pptx/scripts"), path.join(os.homedir(), ".agents/skills/brag-pptx/scripts")]) {
    if (d && fs.existsSync(path.join(d, "extract.mjs"))) return d;
  }
  return null;
}

// ---------------- who is there: the server, the page, the waiting agent ----------------
// <runs>/server.json    {pid, port, url}          written by serve.mjs while it runs
// <runs>/presence.json  {lastSeen, closedAt}       the editor page's heartbeat / "tab closed" beacon
// <runs>/agent.json     {pid, since}               written by wait.mjs while it waits
// <runs>/quit.json      {at}                        the user pressed 結束 studio
export function pidAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}
export const studioFiles = (runs) => ({
  server: path.join(runs, "server.json"), presence: path.join(runs, "presence.json"),
  agent: path.join(runs, "agent.json"), quit: path.join(runs, "quit.json"),
});
