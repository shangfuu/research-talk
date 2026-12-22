// edit-studio · the editor server. Serves the editor page, one page per scene for the live preview, the files of
// every version, and a small JSON API. It never edits a project: "執行 / Run" only queues a request in the runs
// folder; the agent that started the studio picks it up with wait.mjs.
//
// usage: node serve.mjs --project <hyperframes project dir> [--runs <dir>] [--config <pptx.config.json>]
//                      [--deck <existing.pptx>] [--port 4810] [--render-cmd "<cmd with {project} {out}>"] [--plan <research-plan.md>] [--no-open]
//                      [--pptx-cmd "<cmd with {project} {video} {out} {config}>"] [--stops <index.html | stops.json>]
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import {
  parseArgs, readJSON, writeJSON, findRuns, runIds, nextRunId, readProject, scenePage, baseNotes, copyDir, UI_DIR, pidAlive, studioFiles,
  researchScripts, findPlan, baseOutline, readConfig, readStops, withManifest,
} from "./lib.mjs";
import { dropEdits } from "../ui/edits-css.js";

const args = parseArgs(process.argv.slice(2));
const RUNS = findRuns(args);
fs.mkdirSync(RUNS, { recursive: true });

// ---------------- first start: studio.json, v000 = the original project, an empty draft ----------------
const studioFile = path.join(RUNS, "studio.json");
let studio = readJSON(studioFile);
if (!studio) {
  if (!args.project) throw new Error("first start needs --project <hyperframes project dir>");
  const project = path.resolve(args.project);
  if (!fs.existsSync(path.join(project, "index.html"))) throw new Error(`${project} has no index.html — point --project at the Hyperframes project folder`);
  studio = { project, config: {}, renderCmd: null, pptxCmd: null, created: new Date().toISOString() };
}
// options given again on a later start replace the saved ones
if (typeof args.config === "string") studio.config = readConfig(args.config, studio.project);
if (typeof args["render-cmd"] === "string") studio.renderCmd = args["render-cmd"];
if (typeof args["pptx-cmd"] === "string") studio.pptxCmd = args["pptx-cmd"];
writeJSON(studioFile, studio);
const importedStops = typeof args.stops === "string" ? readStops(path.resolve(args.stops)) : null;
// the research plan the outline starts from: --plan, else research-plan.md in or next to the project
if (typeof args.plan === "string" || studio.plan === undefined) {
  studio.plan = findPlan(studio.project, typeof args.plan === "string" ? args.plan : null);
  writeJSON(studioFile, studio);
}
if (!fs.existsSync(path.join(RUNS, "v000", "project", "index.html"))) {
  fs.mkdirSync(path.join(RUNS, "v000"), { recursive: true });
  copyDir(studio.project, path.join(RUNS, "v000", "project"));
  const movie = args.video ? path.resolve(args.video) : path.resolve(studio.project, "../out/talk.mp4");
  if (fs.existsSync(movie)) {
    fs.mkdirSync(path.join(RUNS, "v000", "out"), {recursive:true});
    fs.copyFileSync(movie, path.join(RUNS, "v000", "out", "talk.mp4"));
  }
  // stops from elsewhere (the project has no slideshow manifest): v000 gets one, so splits and notes line up with them
  if (importedStops) {
    const v0 = path.join(RUNS, "v000", "project");
    fs.writeFileSync(path.join(v0, "index.html"), withManifest(readProject(v0), importedStops));
    console.log(`stops: imported into v000 from ${args.stops}`);
  }
  writeJSON(path.join(RUNS, "v000", "request.json"), { id: "v000", base: null, created: new Date().toISOString(), note: "original project", edits: {}, prompts: [] });
  writeJSON(path.join(RUNS, "v000", "status.json"), { state: "done", step: "original project", log: [], outputs: {} });
}
// Old sessions kept only the MP4. Import its sibling deck only if the video still matches.
const initialOut = path.join(RUNS, "v000", "out");
if (!fs.existsSync(path.join(initialOut, "deck.pptx"))) {
  const movie = args.video ? path.resolve(args.video) : path.resolve(studio.project, "../out/talk.mp4");
  const deck = args.deck ? path.resolve(args.deck) : path.join(path.dirname(movie), "deck.pptx");
  const saved = path.join(initialOut, "talk.mp4");
  async function hash(file) {
    const digest = createHash("sha256");
    for await (const chunk of fs.createReadStream(file)) digest.update(chunk);
    return digest.digest("hex");
  }
  if (fs.existsSync(deck) && (args.deck || (fs.existsSync(movie) && fs.existsSync(saved) &&
      await hash(movie) === await hash(saved)))) {
    fs.mkdirSync(initialOut, {recursive:true});
    fs.copyFileSync(deck, path.join(initialOut, "deck.pptx"));
  }
}
const draftFile = path.join(RUNS, "draft.json");
if (!readJSON(draftFile)) writeJSON(draftFile, emptyDraft("v000"));
else if (importedStops) {
  // a later start: the versions exist already, so the stops become draft edits the user sees (and can undo)
  const d = readJSON(draftFile);
  d.stops = { ...(d.stops || {}), ...importedStops };
  writeJSON(draftFile, d);
  console.log(`stops: added to the draft from ${args.stops}`);
}
function emptyDraft(base) { return { base, elements: {}, groups: {}, stops: {}, splits: {}, notes: {}, prompts: [], outline: null }; }

// ---------------- presence: is the page open, is the agent waiting ----------------
const F = studioFiles(RUNS);
fs.rmSync(F.quit, { force: true });
const presence = { lastSeen: Date.now(), closedAt: 0 }; // the page gets a grace period after start
let presenceWritten = 0;
function writePresence(force) {
  if (!force && Date.now() - presenceWritten < 5000) return;
  presenceWritten = Date.now();
  writeJSON(F.presence, presence);
}
writePresence(true);
function agentWaiting() {
  const a = readJSON(F.agent);
  return !!(a && pidAlive(a.pid));
}

// ---------------- state ----------------
const ACTIVE = new Set(["queued", "claimed", "working"]);
function runsState() {
  return runIds(RUNS).map((id) => {
    const req = readJSON(path.join(RUNS, id, "request.json"), {});
    const st = readJSON(path.join(RUNS, id, "status.json"), {});
    const out = path.join(RUNS, id, "out");
    // Older projects sometimes used a different name for their only rendered movie.
    const movies = fs.existsSync(out) ? fs.readdirSync(out).filter(f => f.endsWith(".mp4")) : [];
    const movie = movies.includes("talk.mp4") ? "talk.mp4" : movies.length === 1 ? movies[0] : null;
    const outputs = {
      verification: fs.existsSync(path.join(out, "verify", "index.html")) ? `/files/${id}/out/verify/index.html` : null,
      video: movie ? `/files/${id}/out/${encodeURIComponent(movie)}` : null,
      pptx: fs.existsSync(path.join(out, "deck.pptx")) ? `/files/${id}/out/deck.pptx` : null,
    };
    return { id, base: req.base, created: req.created, note: req.note || "", options: req.options || {}, prompts: (req.prompts || []).length, outline: !!req.outline, dropped: req.dropped || [], deck: st.deck || null,
      edits: Object.keys((req.edits && req.edits.elements) || {}).length, state: st.state, step: st.step, error: st.error, log: (st.log || []).slice(-30), updated: st.updated, outputs };
  });
}
function state() {
  const draft = readJSON(draftFile);
  const runs = runsState();
  // a finished run becomes the base of the draft it came from; its prompts are now part of its source
  if (draft.pendingRun) {
    const r = runs.find((x) => x.id === draft.pendingRun);
    if (!r || r.state === "done") {
      if (r) { draft.base = r.id; dropEdits(draft, new Set(r.dropped)); }
      delete draft.pendingRun;
      writeJSON(draftFile, draft);
    } else if (r.state === "failed") {
      // give the prompts (and the outline edits) back so they can be run again
      const req = readJSON(path.join(RUNS, r.id, "request.json"), {});
      draft.prompts = [...(req.prompts || []), ...(draft.prompts || [])];
      if (req.outline && !draft.outline) draft.outline = req.outline.target;
      delete draft.pendingRun;
      writeJSON(draftFile, draft);
    }
  }
  return { runs: RUNS, project: studio.project, draft, runList: runs, busy: runs.some((r) => ACTIVE.has(r.state)), agentWaiting: agentWaiting() };
}

function projectInfo(id) {
  const dir = path.join(RUNS, id, "project");
  const p = readProject(dir);
  return {
    id, background: p.background, hasManifest: !!p.manifest,
    scenes: p.scenes.map((s) => ({ id: s.id, src: s.src, start: s.start, dur: s.dur, stops: s.stops })),
    notes: baseNotes(p, studio.config), splits: (studio.config && studio.config.splits) || {},
    outline: baseOutline(p, studio.plan), plan: studio.plan,
  };
}

// ---------------- http ----------------
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml", ".webp": "image/webp",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation" };

function sendJSON(res, code, v) { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(v)); }
function sendFile(req, res, file) {
  let st;
  try { st = fs.statSync(file); } catch { res.writeHead(404); return res.end("not found"); }
  if (st.isDirectory()) return sendFile(req, res, path.join(file, "index.html"));
  const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
  const headers = { "content-type": type, "accept-ranges": "bytes", "cache-control": "no-store" };
  if (file.endsWith(".pptx")) headers["content-disposition"] = `attachment; filename="${path.basename(path.dirname(path.dirname(file)))}-deck.pptx"`;
  const range = req.headers.range && req.headers.range.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    const a = range[1] ? +range[1] : 0, b = range[2] ? +range[2] : st.size - 1;
    res.writeHead(206, { ...headers, "content-range": `bytes ${a}-${b}/${st.size}`, "content-length": b - a + 1 });
    return fs.createReadStream(file, { start: a, end: b }).pipe(res);
  }
  res.writeHead(200, { ...headers, "content-length": st.size });
  fs.createReadStream(file).pipe(res);
}
const body = (req) => new Promise((ok, bad) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } }); });
const inside = (root, p) => { const r = path.resolve(root, p); return r === root || r.startsWith(root + path.sep) ? r : null; };
const validRun = (id) => /^v\d{3,}$/.test(id) && fs.existsSync(path.join(RUNS, id));

const verifying = new Set();
async function verifyPair(id) {
  const scripts = researchScripts();
  if (!scripts) throw new Error("Install research-talk alongside edit-studio");
  const dir = path.join(RUNS, id), out = path.join(dir, "out");
  const project = path.join(dir, id === "v000" ? "project" : "baked");
  const cfg = path.join(dir, "pptx.config.json");
  if (id === "v000") writeJSON(cfg, studio.config);
  await new Promise((resolve, reject) => {
    const child = spawn(process.env.PYTHON || "python3",
      [path.join(scripts, "verify.py"), out, project, cfg], {stdio:["ignore","ignore","pipe"]});
    let detail = "";
    child.stderr.on("data", buf => { detail = (detail + buf).slice(-600); });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(new Error(detail || "Verification failed")));
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    const p = decodeURIComponent(url.pathname);
    if (p === "/") return sendFile(req, res, path.join(UI_DIR, "index.html"));
    if (p.startsWith("/ui/")) { const f = inside(UI_DIR, p.slice(4)); return f ? sendFile(req, res, f) : sendJSON(res, 403, {}); }

    if (p === "/api/state" && req.method === "GET") {
      presence.lastSeen = Date.now();
      writePresence(false);
      return sendJSON(res, 200, state());
    }
    if (p === "/api/bye" && req.method === "POST") { // the tab was closed or reloaded
      presence.closedAt = Date.now();
      writePresence(true);
      return sendJSON(res, 200, { ok: true });
    }
    if (p === "/api/quit" && req.method === "POST") { // 結束 studio
      writeJSON(F.quit, { at: new Date().toISOString() });
      sendJSON(res, 200, { ok: true });
      setTimeout(shutdown, 300);
      return;
    }
    let m;
    if ((m = p.match(/^\/api\/project\/(v\d{3,})$/))) return validRun(m[1]) ? sendJSON(res, 200, projectInfo(m[1])) : sendJSON(res, 404, { error: "no such version" });

    if (p === "/api/verify" && req.method === "POST") {
      if (req.headers.origin !== "http://" + req.headers.host ||
          !req.headers["content-type"]?.startsWith("application/json")) return sendJSON(res, 403, {});
      const { id } = await body(req);
      const version = runsState().find(r => r.id === id);
      if (!version || version.state !== "done" || !version.outputs.pptx || !version.outputs.video?.endsWith("/talk.mp4"))
        return sendJSON(res, 400, {error: "Build both deck.pptx and talk.mp4 first."});
      if (verifying.has(id)) return sendJSON(res, 409, {error: "Verification already running"});
      verifying.add(id);
      try {
        await verifyPair(id);
        return sendJSON(res, 200, {url: `/files/${id}/out/verify/index.html`});
      } finally { verifying.delete(id); }
    }
    if (p === "/api/draft" && req.method === "PUT") {
      const d = await body(req);
      const cur = readJSON(draftFile);
      writeJSON(draftFile, { ...emptyDraft(cur.base), ...d, base: cur.base, pendingRun: cur.pendingRun });
      return sendJSON(res, 200, { ok: true });
    }
    if (p === "/api/load" && req.method === "POST") {
      const { id } = await body(req);
      if (!validRun(id)) return sendJSON(res, 404, { error: "no such version" });
      const r = readJSON(path.join(RUNS, id, "request.json"), {});
      const e = r.edits || {};
      writeJSON(draftFile, { ...emptyDraft(id), elements: e.elements || {}, groups: e.groups || {}, stops: e.stops || {}, splits: e.splits || {}, notes: e.notes || {} });
      return sendJSON(res, 200, state());
    }
    if (p === "/api/run" && req.method === "POST") {
      const opts = await body(req);
      const s = state();
      if (s.busy) return sendJSON(res, 409, { error: "a run is already in progress" });
      const draft = s.draft;
      const id = nextRunId(RUNS);
      fs.mkdirSync(path.join(RUNS, id));
      const { elements, groups, stops, splits, notes, prompts, outline } = draft;
      writeJSON(path.join(RUNS, id, "request.json"), {
        id, base: draft.base, created: new Date().toISOString(), note: String(opts.note || ""),
        options: { video: opts.video !== false, pptx: opts.pptx !== false },
        edits: { elements, groups: groups || {}, stops, splits, notes }, prompts: prompts || [],
        outline: outline ? { base: projectInfo(draft.base).outline, target: outline } : null,
      });
      writeJSON(path.join(RUNS, id, "status.json"), { state: "queued", step: "waiting for the agent", log: [{ t: new Date().toISOString(), msg: "queued" }] });
      writeJSON(draftFile, { ...draft, prompts: [], outline: null, pendingRun: id });
      return sendJSON(res, 200, state());
    }

    // one scene on its own page, for the live preview
    if ((m = p.match(/^\/scene\/(v\d{3,})\/([^/]+)$/))) {
      if (!validRun(m[1])) return sendJSON(res, 404, {});
      const proj = readProject(path.join(RUNS, m[1], "project"));
      const html = scenePage(proj, m[2], { base: `/files/${m[1]}/project/` });
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      return res.end(html);
    }
    if ((m = p.match(/^\/files\/(v\d{3,})\/(.*)$/))) {
      const f = inside(path.join(RUNS, m[1]), m[2]);
      return f ? sendFile(req, res, f) : sendJSON(res, 403, {});
    }
    sendJSON(res, 404, { error: "not found" });
  } catch (e) {
    sendJSON(res, 500, { error: String(e && e.message || e) });
  }
});

const port = +(args.port || 4810);
server.on("error", (e) => {
  if (e.code === "EADDRINUSE") { console.error(`port ${port} is in use — is the studio already running? (pass --port to use another)`); process.exit(1); }
  throw e;
});
function shutdown() {
  fs.rmSync(F.server, { force: true });
  server.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
server.listen(port, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${port}/`;
  writeJSON(F.server, { pid: process.pid, port, url, started: new Date().toISOString() });
  console.log(`edit-studio ${url}`);
  console.log(`runs folder: ${RUNS}`);
  if (!args["no-open"]) {
    const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
    const a = process.platform === "win32" ? ["/c", "start", "", url] : [url];
    try { spawn(cmd, a, { stdio: "ignore", detached: true }).unref(); } catch {}
  }
});
