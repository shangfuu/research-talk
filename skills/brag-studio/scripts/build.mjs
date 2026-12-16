// brag-studio · build a run: bake the edits into <runs>/<id>/baked/, then make out/deck.pptx (brag-pptx) and
// out/brag.mp4 (hyperframes render, or the studio's render command). Progress goes to the editor page.
//
// usage: node build.mjs --run <id> [--runs <dir>] [--only pptx|video]
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { parseArgs, readJSON, writeJSON, findRuns, setStatus, bake, bragPptxDir, readProject, OUTLINE_FILE, storyList } from "./lib.mjs";

const args = parseArgs(process.argv.slice(2));
const RUNS = findRuns(args);
const id = args.run;
if (!id || !fs.existsSync(path.join(RUNS, id, "request.json"))) { console.error("--run <id> of an existing run is required"); process.exit(2); }
const dir = path.join(RUNS, id);
const req = readJSON(path.join(dir, "request.json"));
const studio = readJSON(path.join(RUNS, "studio.json"));
const opts = { ...req.options };
if (args.only === "pptx") opts.video = false;
if (args.only === "video") opts.pptx = false;
const OUT = path.join(dir, "out"), WORK = path.join(dir, "work");
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(WORK, { recursive: true });

const step = (msg) => { console.log(`· ${msg}`); setStatus(RUNS, id, { state: "working", step: msg }, msg); };

function run(cmd, argv, { cwd, log, shell = false } = {}) {
  return new Promise((ok, bad) => {
    const out = fs.createWriteStream(log, { flags: "a" });
    out.write(`\n$ ${[cmd, ...argv].join(" ")}\n`);
    const p = spawn(cmd, argv, { cwd, shell, stdio: ["ignore", "pipe", "pipe"] });
    let tail = "";
    const keep = (b) => { out.write(b); tail = (tail + b).slice(-4000); };
    p.stdout.on("data", keep);
    p.stderr.on("data", keep);
    p.on("error", bad);
    p.on("close", (code) => { out.end(); code === 0 ? ok() : bad(new Error(`${cmd} exited ${code}\n${tail.trim().split("\n").slice(-12).join("\n")}\n(full log: ${log})`)); });
  });
}

// after an outline change: every card must name a scene of the project; save the outline with the version, and move
// the stops the user set along with their scene (stops are times in the whole video)
function settleOutline() {
  if (!req.outline) return;
  const target = readJSON(path.join(dir, "outline.json")) || req.outline.target;
  const proj = readProject(path.join(dir, "project"));
  const live = target.scenes.filter((s) => !s.cut);
  const missing = live.filter((s) => !s.id || !proj.scenes.some((x) => x.id === s.id));
  if (missing.length) throw new Error(`outline scenes not in the project: ${missing.map((s) => s.id || `(no id: "${s.title}")`).join(", ")} — create them, and put each new scene's id into ${path.join(dir, "outline.json")}`);
  const order = proj.scenes.slice().sort((a, b) => a.start - b.start).map((x) => x.id).filter((x) => live.some((s) => s.id === x));
  if (order.join() !== live.map((s) => s.id).join()) console.log(`! scene order in the project (${order.join(" → ")}) differs from the outline`);
  writeJSON(path.join(dir, "project", OUTLINE_FILE), { story: storyList(target.story).map((x) => (x.kind === "direction" ? { ...x, text: "" } : x)), scenes: live.map(({ id: sid, title, visual, voice }) => ({ id: sid, title, visual, voice })) });
  const old = readProject(path.join(RUNS, req.base, "project"));
  req.edits = req.edits || {};
  if (!req.outline.stops0) req.outline.stops0 = req.edits.stops || {}; // the stops as the user set them (a rebuild starts from these)
  const stops = {};
  for (const [sid, arr] of Object.entries(req.outline.stops0)) {
    const a = old.scenes.find((x) => x.id === sid), b = proj.scenes.find((x) => x.id === sid);
    if (a && b) stops[sid] = arr.map((t) => +Math.min(b.start + b.dur, Math.max(b.start + 0.05, t - a.start + b.start)).toFixed(3));
  }
  req.edits.stops = stops;
  writeJSON(path.join(dir, "request.json"), req);
}

try {
  if (req.outline) { step("checking the outline against the project"); settleOutline(); }
  step("applying layout, stops and notes");
  const { dst, cfgFile } = bake(RUNS, id);

  if (opts.pptx) {
    const S = bragPptxDir();
    if (!S) throw new Error("brag-pptx scripts not found — install the brag-pptx skill next to brag-studio, or set BRAG_PPTX=<its scripts dir>");
    const log = path.join(WORK, "pptx.log");
    step("brag-pptx: checking dependencies");
    await run("bash", [path.join(S, "setup.sh")], { log });
    step("brag-pptx: extracting scenes (takes a while)");
    await run("node", [path.join(S, "extract.mjs"), "--project", dst, "--out", path.join(WORK, "pptx"), "--config", cfgFile], { log });
    step("brag-pptx: building deck.pptx");
    await run(process.env.PYTHON || "python3", [path.join(S, "build_pptx.py"), "--extract", path.join(WORK, "pptx"), "--out", path.join(OUT, "deck.pptx"), "--config", cfgFile], { log });
  }

  if (opts.video) {
    const log = path.join(WORK, "render.log");
    const out = path.join(OUT, "brag.mp4");
    step("rendering the video (takes a while)");
    if (studio.renderCmd) {
      const cmd = studio.renderCmd.replaceAll("{project}", JSON.stringify(dst)).replaceAll("{out}", JSON.stringify(out));
      await run(cmd, [], { cwd: dst, log, shell: true });
    } else {
      await run("npx", ["--yes", "hyperframes", "render", "--output", out], { cwd: dst, log });
    }
    if (!fs.existsSync(out)) throw new Error(`the render finished but ${out} was not written (see ${log})`);
  }

  setStatus(RUNS, id, { state: "done", step: "done" }, "done");
  console.log(`DONE ${id}`);
  if (opts.pptx) console.log(`  pptx:  ${path.join(OUT, "deck.pptx")}`);
  if (opts.video) console.log(`  video: ${path.join(OUT, "brag.mp4")}`);
} catch (e) {
  const msg = String(e.message || e);
  setStatus(RUNS, id, { state: "failed", step: "failed", error: msg }, `failed: ${msg.split("\n")[0]}`);
  console.error(`FAILED ${id}\n${msg}`);
  process.exit(1);
}
