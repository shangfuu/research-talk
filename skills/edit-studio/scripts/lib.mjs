// edit-studio shared helpers: the runs folder, project parsing, scene pages, baking edits into a project copy.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { cssFor, fullSelector, dropEdits } from "../ui/edits-css.js";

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
// <runs>/vNNN/baked/             project + edits applied (what is rendered); out/ holds talk.mp4 / deck.pptx
export function findRuns(args) {
  if (args.runs) return path.resolve(args.runs);
  if (args.project) return path.join(path.dirname(path.resolve(args.project)), "edit-studio");
  let d = process.cwd();
  for (;;) {
    if (fs.existsSync(path.join(d, "studio.json"))) return d;
    if (fs.existsSync(path.join(d, "edit-studio", "studio.json"))) return path.join(d, "edit-studio");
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

// one scene on its own page, the way research-talk loads it (template content + gsap + window.__timelines)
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

// index.html with a slideshow manifest: the given stops per scene ({sceneId: [times in the video]}), else the scene's own
export function withManifest(proj, stopsBy = {}) {
  const slides = proj.scenes.map((sc) => {
    const end = +(sc.start + sc.dur).toFixed(3);
    const stops = ((stopsBy && stopsBy[sc.id]) || sc.stops).map(Number).filter((t) => t > sc.start && t <= end + 1e-6).sort((a, b) => a - b);
    return { sceneId: sc.id, startTime: sc.start, endTime: end, fragments: stops.length ? stops : [end] };
  });
  const json = JSON.stringify({ version: 1, slides });
  const index = proj.indexHtml;
  return MANIFEST_RE.test(index)
    ? index.replace(MANIFEST_RE, () => `<script type="application/hyperframes-slideshow+json">${json}</script>`)
    : index.replace(/<\/head>/i, () => `<script type="application/hyperframes-slideshow+json">${json}</script>\n</head>`);
}

// click stops from another file, for a project without a slideshow manifest of its own: an index.html that has one,
// the manifest JSON ({slides: [{sceneId, fragments}]}), or {sceneId: [times]}
export function readStops(file) {
  const text = fs.readFileSync(file, "utf8");
  const m = text.match(MANIFEST_RE);
  let j;
  try { j = JSON.parse(m ? m[1] : text); } catch { throw new Error(`${file}: no slideshow manifest or stops JSON in it`); }
  if (Array.isArray(j.slides)) return Object.fromEntries(j.slides.map((s) => [s.sceneId, (s.fragments || []).map(Number)]));
  if (j && typeof j === "object" && Object.values(j).every(Array.isArray)) return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, v.map(Number)]));
  throw new Error(`${file}: expected a slideshow manifest or {sceneId: [times]}`);
}

// a pptx config with its file paths (notes) made absolute. research-talk reads them relative to the project dir, so they are
// resolved against the user's project here; otherwise they would point next to each copy in the runs folder.
export function readConfig(file, projectDir) {
  const cfg = readJSON(path.resolve(file));
  if (!cfg) throw new Error(`cannot read ${file}`);
  if (typeof cfg.notes === "string" && !path.isAbsolute(cfg.notes)) {
    cfg.notes = path.resolve(projectDir, cfg.notes);
    if (!fs.existsSync(cfg.notes)) console.log(`! notes file ${cfg.notes} (from ${file}, relative to the project) does not exist`);
  }
  return cfg;
}

// notes from the pptx config: {sceneId: [note per stop]} (narration.json-style notes are left to research-talk)
export function baseNotes(proj, cfg) {
  if (!cfg || typeof cfg.notes !== "string") return {};
  const j = readJSON(path.resolve(proj.dir, cfg.notes), {});
  return j && !Array.isArray(j.scenes) ? j : {};
}

// ---------------- copy / bake ----------------
export function copyDir(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true, filter: (p) => !/(^|\/)(\.DS_Store|__research_talk_[^/]*|\.studio-[^/]*)$/.test(p) });
}

// baked/ = project/ + edits: CSS appended to each composition, stops written into the slideshow manifest,
// notes + page splits into the pptx config. Returns the pptx config path for research-talk.
export function bake(runs, id) {
  const req = readJSON(path.join(runs, id, "request.json"));
  const studio = readJSON(path.join(runs, "studio.json"));
  const src = path.join(runs, id, "project"), dst = path.join(runs, id, "baked");
  copyDir(src, dst);
  const proj = readProject(dst);
  const edits = req.edits || {};

  for (const sc of proj.scenes) {
    const css = cssFor(edits, sc.id);
    const changes = Object.values(edits.elements || {}).filter(e => e.scene === sc.id && typeof e.text === "string")
      .map(e => [fullSelector(sc.id, e.sel), e.text]);
    if (!css && !changes.length) continue;
    const f = path.join(dst, sc.src);
    let html = fs.readFileSync(f, "utf8");
    const data = JSON.stringify(changes).replaceAll("<", "\\u003c");
    const text = changes.length ? `<script>(()=>{for(const [selector,value] of ${data}){const el=document.querySelector(selector);if(el&&!el.children.length)el.textContent=value}})()</script>` : "";
    const tag = `${text}<style data-edit-studio>\n${css}</style>\n`;
    html = /<\/template>\s*$/.test(html) ? html.replace(/<\/template>\s*$/, () => `${tag}</template>\n`) : html + tag;
    fs.writeFileSync(f, html);
  }

  // slideshow manifest with the edited stops
  fs.writeFileSync(path.join(dst, "index.html"), withManifest(proj, edits.stops));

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

// ---------------- retiring layout edits ----------------
// Layout edits ride along from version to version in the draft. When the agent folds one into the source (or a prompt
// removes the element it pointed at), it has to leave both the run's request and the draft, or the next version
// applies it again. The keys go to request.json "dropped"; the server and the page drop them from the draft when the
// run is done.
export function dropRunEdits(runs, id, keys, why = "") {
  const f = path.join(runs, id, "request.json");
  const req = readJSON(f);
  const gone = new Set(keys);
  const hit = dropEdits(req.edits, gone);
  req.dropped = [...new Set([...(req.dropped || []), ...keys])];
  if (why) req.droppedWhy = { ...(req.droppedWhy || {}), ...Object.fromEntries(keys.map((k) => [k, why])) };
  writeJSON(f, req);
  // the run is already done and the draft sits on it: drop them from the saved draft too (an open page that saves its
  // own copy afterwards may put them back; reload it)
  const draftFile = path.join(runs, "draft.json"), draft = readJSON(draftFile);
  let late = false;
  if (draft && draft.base === id && draft.pendingRun !== id) { dropEdits(draft, gone); writeJSON(draftFile, draft); late = true; }
  return { hit, late };
}

// element edits whose selector matches nothing in the scene any more (the markup changed). Loads every scene that has
// edits in headless Chrome; returns null when Chrome / puppeteer is not available.
export async function missingEdits(projectDir, edits) {
  const els = Object.entries((edits && edits.elements) || {});
  if (!els.length) return [];
  const puppeteer = loadPuppeteer(), chrome = findChrome();
  if (!puppeteer || !chrome) return null;
  const proj = readProject(projectDir);
  const missing = [];
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--allow-file-access-from-files", "--no-sandbox"] });
  try {
    for (const sid of [...new Set(els.map(([, e]) => e.scene))]) {
      const sc = proj.scenes.find((s) => s.id === sid);
      const mine = els.filter(([, e]) => e.scene === sid);
      if (!sc) { missing.push(...mine.map(([k]) => k)); continue; }
      const file = path.join(projectDir, `.studio-check-${sid}.html`);
      fs.writeFileSync(file, scenePage(proj, sid));
      const page = await browser.newPage();
      try {
        await page.goto("file://" + file, { waitUntil: "load", timeout: 60000 });
        await page.waitForFunction((k) => !!(window.__timelines && window.__timelines[k]), { timeout: 30000, polling: 100 }, sid);
        const sels = mine.map(([, e]) => fullSelector(sid, e.sel));
        const found = await page.evaluate((ss) => ss.map((s) => { try { return !!document.querySelector(s); } catch { return false; } }), sels);
        mine.forEach(([k], i) => { if (!found[i]) missing.push(k); });
      } finally {
        await page.close();
        fs.rmSync(file, { force: true });
      }
    }
  } finally {
    await browser.close();
  }
  return missing;
}

// ---------------- outline: the story + one card per scene ----------------
// Each version's project/ may hold studio-outline.json ({story, scenes: [{key, id, title, visual, voice}]}), written
// by build.mjs after an outline change. Without it the outline is read from the project's scenes plus research-plan.md.
// story is a list of short items [{group, label, text}] (the plan's own headings / table rows / "**Key**: value" bullets),
// led by one empty "direction" item where the user says how this version should change the story.
export const OUTLINE_FILE = "studio-outline.json";

export function findPlan(project, explicit) {
  const c = explicit ? [path.resolve(explicit)] : [path.join(project, "research-plan.md"), path.join(path.dirname(project), "research-plan.md")];
  return c.find((f) => fs.existsSync(f)) || null;
}

const clean = (s) => String(s || "").replace(/\*\*|`/g, "").replace(/<br\s*\/?>/gi, "\n").trim();
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function matchId(name, ids) {
  const n = clean(name).toLowerCase();
  if (!n) return null;
  const exact = ids.find((id) => id.toLowerCase() === n);
  if (exact) return exact;
  const hits = ids.filter((id) => new RegExp(`(^|[^\\w-])${reEsc(id.toLowerCase())}($|[^\\w-])`).test(n));
  return hits.length === 1 ? hits[0] : null;
}

const DIRECTION = { kind: "direction", group: "", label: "這一版想怎麼改故事", text: "" };
const cellsOf = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
// the part of the plan before the storyboard → readable items, no markdown syntax left
function storyItems(lines) {
  const items = [];
  let group = "", block = [];
  const flush = () => {
    const b = block.filter((l) => l.trim()); block = [];
    if (!b.length) return;
    if (b.every((l) => /^\s*\|/.test(l))) { // a table: one item per row, first cell is the label
      const rows = b.filter((l) => !/^\s*\|[\s:|-]+\|\s*$/.test(l)).map(cellsOf);
      for (const r of rows.slice(1)) items.push({ group, label: clean(r[0]), text: clean(r.slice(1).filter(Boolean).join(" · ")) });
      return;
    }
    const kv = b.map((l) => l.match(/^\s*[-*]\s+\*\*(.+?)\*\*\s*[:：]?\s*(.*)$/));
    if (kv.every(Boolean)) { kv.forEach((m) => items.push({ group, label: clean(m[1]).replace(/[:：]$/, ""), text: clean(m[2]) })); return; }
    const text = clean(b.map((l) => l.replace(/^\s*[-*]\s+/, "• ")).join("\n"));
    const last = items[items.length - 1];
    if (last && last.group === group && last.label === group) last.text += "\n" + text; // more paragraphs of one section
    else items.push({ group, label: group || "說明", text });
  };
  for (const l of lines) {
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flush();
      const t = clean(h[2]);
      if (h[1] === "#") items.push({ group: "", label: "名稱", text: t.replace(/^research(?:[ -]+talk)?\s+plan\s*[:：—-]\s*/i, "") });
      else group = t.replace(/^[\d.]+\s*/, "");
    } else if (!l.trim()) flush();
    else block.push(l);
  }
  flush();
  return [{ ...DIRECTION }, ...items.filter((it) => it.text)];
}
// older saved outlines kept the story as one text
export function storyList(story) {
  if (Array.isArray(story)) return story.some((x) => x.kind === "direction") ? story : [{ ...DIRECTION }, ...story];
  return [{ ...DIRECTION }, ...(story ? [{ group: "", label: "整體故事", text: String(story) }] : [])];
}

// best-effort: research plans differ (tables, "### Scene n — name", "**scene-id**" voiceover blocks); what is not found stays empty
export function parsePlan(text, ids) {
  const out = { story: "", title: {}, visual: {}, voice: {} };
  if (!text) return out;
  const lines = text.split(/\r?\n/);
  const sb = lines.findIndex((l) => /^#{1,4}\s.*(storyboard|分鏡|腳本)/i.test(l));
  out.story = storyItems(sb > 0 ? lines.slice(0, sb) : lines.slice(0, 60));
  const set = (k, id, v) => { if (id && v && !out[k][id]) out[k][id] = v; };

  // tables: a header row, then rows; the scene column names the scene, the longest other cell describes it
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*\|/.test(lines[i]) || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || "")) continue;
    const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    const head = cells(lines[i]).map((h) => h.toLowerCase());
    const sceneCol = head.findIndex((h) => /scene|場景|^id$/.test(h));
    const contentCol = head.findIndex((h) => /content|visual|畫面|內容|key/.test(h));
    for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) {
      if (sceneCol < 0 || contentCol < 0) continue; // not a storyboard table
      const row = cells(lines[i]);
      const id = matchId(row[sceneCol], ids);
      if (!id) continue;
      set("visual", id, clean(row[contentCol]));
      if (clean(row[sceneCol]).toLowerCase() !== id.toLowerCase()) set("title", id, clean(row[sceneCol]));
    }
  }

  // "### Scene 3 — name — 4s" headings with a paragraph under them (matched by name, else by order)
  const heads = [];
  lines.forEach((l, i) => { const m = l.match(/^#{2,4}\s*(?:scene|場景)\s*(\d+)\s*[—–:\-]\s*(.+?)(?:\s*[—–]\s*[\d.]+\s*s)?\s*$/i); if (m) heads.push({ i, n: +m[1], name: m[2] }); });
  heads.forEach((h, k) => {
    const id = matchId(h.name, ids) || (heads.length === ids.length ? ids[k] : null);
    const end = k + 1 < heads.length ? heads[k + 1].i : lines.length;
    const para = [];
    for (let j = h.i + 1; j < end; j++) {
      const l = lines[j].trim();
      if (/^#/.test(l) || /^[\w\s/-]{3,30}:/.test(l)) break;
      if (l) para.push(l); else if (para.length) break;
    }
    set("title", id, clean(h.name));
    set("visual", id, clean(para.join("\n")));
  });

  // "**scene-id**" followed by "- line" bullets: the narration
  lines.forEach((l, i) => {
    const m = l.match(/^\s*\*\*([^*]+)\*\*\s*$/);
    const id = m && matchId(m[1], ids);
    if (!id) return;
    const said = [];
    for (let j = i + 1; j < lines.length; j++) {
      const t = lines[j].trim();
      if (/^[-*]\s+/.test(t)) said.push(t.replace(/^[-*]\s+/, ""));
      else if (t || said.length) break;
    }
    set("voice", id, said.join("\n"));
  });
  // no scene name: a short lead-in before "：" in the description ("背景與痛點：…")
  for (const id of ids) { const m = !out.title[id] && (out.visual[id] || "").match(/^([^：\n]{2,24})：/); if (m) out.title[id] = m[1].trim(); }
  return out;
}

// the outline of one version: saved card text where there is some, durations always from the project itself
export function baseOutline(proj, planFile) {
  const scenes = proj.scenes.slice().sort((a, b) => a.start - b.start);
  const saved = readJSON(path.join(proj.dir, OUTLINE_FILE));
  const ids = scenes.map((s) => s.id);
  const plan = saved ? null : parsePlan(planFile && fs.existsSync(planFile) ? fs.readFileSync(planFile, "utf8") : "", ids);
  return {
    story: storyList(saved ? saved.story : plan.story),
    scenes: scenes.map((s) => {
      const v = saved ? (saved.scenes || []).find((x) => x.id === s.id) || {} : { title: plan.title[s.id], visual: plan.visual[s.id], voice: plan.voice[s.id] };
      return { key: s.id, id: s.id, title: v.title || s.id, visual: v.visual || "", voice: v.voice || "", dur: s.dur };
    }),
  };
}

// ---------------- headless chrome (shared with research-talk: ~/.cache/research-talk) ----------------
export function loadPuppeteer(dirs = []) {
  for (const d of [...dirs, process.cwd(), path.join(os.homedir(), ".cache/research-talk")]) {
    try { return createRequire(path.join(path.resolve(d), "package.json"))("puppeteer-core"); } catch {}
  }
  return null;
}
export function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  for (const r of [path.join(os.homedir(), ".cache/hyperframes/chrome"), path.join(os.homedir(), ".cache/research-talk/chrome"), path.join(os.homedir(), ".cache/puppeteer")]) {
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

// research-talk scripts: sibling skill folder, or $RESEARCH_TALK_SCRIPTS
export function researchScripts() {
  for (const d of [path.resolve(HERE, "../../research-talk/scripts"), process.env.RESEARCH_TALK_SCRIPTS, path.join(os.homedir(), ".claude/skills/research-talk/scripts"), path.join(os.homedir(), ".agents/skills/research-talk/scripts")]) {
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
