// brag-studio · build a run: bake the edits into <runs>/<id>/baked/, then make out/deck.pptx (brag-pptx) and
// out/brag.mp4 (hyperframes render, or the studio's render command). Progress goes to the editor page.
//
// usage: node build.mjs --run <id> [--runs <dir>] [--only pptx|video]
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { parseArgs, readJSON, findRuns, setStatus, bake, bragPptxDir } from "./lib.mjs";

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

try {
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
