// edit-studio · build a run: drop layout edits that match nothing any more, bake the edits into <runs>/<id>/baked/, then
// make out/deck.pptx (research-talk + check.py, or the studio's pptx command) and out/talk.mp4 (hyperframes render, or the
// studio's render command). Progress, and what the deck contains, go to the editor page.
//
// usage: node build.mjs --run <id> [--runs <dir>] [--only pptx|video]
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { parseArgs, readJSON, writeJSON, findRuns, setStatus, bake, researchScripts, readProject, OUTLINE_FILE, storyList, missingEdits, dropRunEdits } from "./lib.mjs";

const args = parseArgs(process.argv.slice(2));
const RUNS = findRuns(args);
const id = args.run;
if (!id || !fs.existsSync(path.join(RUNS, id, "request.json"))) { console.error("--run <id> of an existing run is required"); process.exit(2); }
const dir = path.join(RUNS, id);
if (fs.existsSync(path.join(dir, "release"))) throw new Error("verified version is immutable; start a fresh run");
let req = readJSON(path.join(dir, "request.json"));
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

// what is in a deck: slides, slides with notes, clicks, embedded movies (read straight from the zip)
const DECK_PY = `
import json, re, sys, zipfile
z = zipfile.ZipFile(sys.argv[1]); n = z.namelist()
slides = [f for f in n if re.match(r"ppt/slides/slide\\d+\\.xml$", f)]
notes = sum(1 for f in n if re.match(r"ppt/notesSlides/notesSlide\\d+\\.xml$", f) and re.sub(r"<[^>]+>", "", re.sub(r'<p:sp>(?:(?!</p:sp>).)*?type="sldNum"(?:(?!</p:sp>).)*?</p:sp>', "", z.read(f).decode("utf8"), flags=re.S)).strip())
clicks = sum(z.read(f).decode("utf8").count('nodeType="clickEffect"') for f in slides)
movies = sum(1 for f in n if f.startswith("ppt/media/") and f.lower().endswith((".mp4", ".mov", ".m4v")))
print(json.dumps({"slides": len(slides), "notes": notes, "clicks": clicks, "movies": movies}))
`;
function deckSummary(file, log) {
  return new Promise((ok) => {
    const p = spawn(process.env.PYTHON || "python3", ["-c", DECK_PY, file], { stdio: ["ignore", "pipe", "pipe"] });
    let s = "";
    p.stdout.on("data", (b) => (s += b));
    p.stderr.on("data", (b) => fs.appendFileSync(log, b));
    p.on("close", () => { try { ok(JSON.parse(s)); } catch { ok(null); } });
  });
}
const sh = (s) => JSON.stringify(s);
const fill = (cmd, vars) => Object.entries(vars).reduce((c, [k, v]) => c.replaceAll(`{${k}}`, sh(v)), cmd);

try {
  if (req.outline) { step("checking the outline against the project"); settleOutline(); }

  // layout edits that match nothing any more (a prompt changed the markup) would be applied to nothing and carried on
  step("checking the layout edits against the project");
  const missing = await missingEdits(path.join(dir, "project"), req.edits);
  if (missing === null) console.log("! headless Chrome not found: layout edits not checked against the project");
  else if (missing.length) {
    dropRunEdits(RUNS, id, missing, "matches nothing in the project");
    req = readJSON(path.join(dir, "request.json"));
    const msg = `dropped ${missing.length} layout edit(s) that match nothing in the project: ${missing.join(", ")}`;
    console.log(`! ${msg}`);
    setStatus(RUNS, id, {}, msg);
  }

  step("applying layout, stops and notes");
  const { dst, cfgFile } = bake(RUNS, id);
  const video = path.join(OUT, "talk.mp4"), deck = path.join(OUT, "deck.pptx");

  // Keep previous drafts in case a retry fails or renders just one format.
  const archive = path.join(WORK, "previous-" + Date.now());
  for (const f of [opts.pptx && deck, opts.video && video, path.join(OUT, "review.json")]) {
    if (f && fs.existsSync(f)) {
      fs.mkdirSync(archive, {recursive:true});
      fs.renameSync(f, path.join(archive, path.basename(f)));
    }
  }
  // a project's own pptx pipeline (--pptx-cmd) may cut clips from the video, so the video goes first then
  const pptxNeedsVideo = !!(studio.pptxCmd && studio.pptxCmd.includes("{video}"));
  if (opts.pptx && pptxNeedsVideo && !opts.video && !fs.existsSync(video)) throw new Error("the pptx command uses {video}, but this run does not render the video — run it with the video");
  const renderVideo = async () => {
    const log = path.join(WORK, "render.log");
    step("rendering the video (takes a while)");
    if (studio.renderCmd) await run(fill(studio.renderCmd, { project: dst, out: video }), [], { cwd: dst, log, shell: true });
    else await run("npx", ["--yes", "hyperframes", "render", "--output", video], { cwd: dst, log });
    if (!fs.existsSync(video)) throw new Error(`the render finished but ${video} was not written (see ${log})`);
  };
  if (opts.video && pptxNeedsVideo) await renderVideo();

  if (opts.pptx && studio.pptxCmd) {
    const log = path.join(WORK, "pptx.log");
    step("building deck.pptx with the project's pptx command (takes a while)");
    await run(fill(studio.pptxCmd, { project: dst, video, out: deck, config: cfgFile }), [], { cwd: dst, log, shell: true });
    if (!fs.existsSync(deck)) throw new Error(`the pptx command finished but ${deck} was not written (see ${log})`);
  } else if (opts.pptx) {
    const S = researchScripts();
    if (!S) throw new Error("research-talk scripts not found — install the research-talk skill next to edit-studio, or set RESEARCH_TALK_SCRIPTS=<its scripts dir>");
    const log = path.join(WORK, "pptx.log");
    step("research-talk: checking dependencies");
    await run("bash", [path.join(S, "setup.sh")], { log });
    step("research-talk: extracting scenes (takes a while)");
    await run("node", [path.join(S, "extract.mjs"), "--project", dst, "--out", path.join(WORK, "pptx"), "--config", cfgFile], { log });
    step("research-talk: building deck.pptx");
    await run(process.env.PYTHON || "python3", [path.join(S, "build_pptx.py"), "--extract", path.join(WORK, "pptx"), "--out", deck, "--config", cfgFile], { log });
    step("research-talk: checking the deck");
    await run(process.env.PYTHON || "python3", [path.join(S, "check.py"), "--extract", path.join(WORK, "pptx"), "--deck", deck], { log });
  }
  let summary = null;
  if (opts.pptx) {
    summary = await deckSummary(deck, path.join(WORK, "pptx.log"));
    if (!summary || !summary.slides) throw new Error(`${deck} has no slides (see ${path.join(WORK, "pptx.log")})`);
    summary.pipeline = studio.pptxCmd ? "project" : "research-talk";
  }

  if (opts.video && !pptxNeedsVideo) await renderVideo();

  const paired = fs.existsSync(deck) && fs.existsSync(video);
  if (opts.pptx || opts.video) {
    const scripts = researchScripts();
    if (!scripts) throw new Error("install research-talk alongside edit-studio");
    step(paired ? "comparing playback frames" : "checking draft structure and timeline");
    await run(process.env.PYTHON || "python3", [path.join(scripts, paired ? "verify.py" : "review.py"), OUT, dst, cfgFile], {log:path.join(WORK, "review.log")});
  }
  const deckLine = summary && `${summary.slides} slides, ${summary.notes} with notes, ${summary.clicks} clicks, ${summary.movies} movies (${summary.pipeline === "project" ? "the project's pptx command" : "plain research-talk"})`;
  setStatus(RUNS, id, { state: "done", step: "草稿已建立，待播放驗證", deck: summary }, deckLine ? `done · deck: ${deckLine}` : "done");
  console.log(`DRAFT ${id}`);
  if (opts.pptx) console.log(`  pptx:  ${deck}\n         ${deckLine}`);
  if (opts.video) console.log(`  video: ${video}`);
  if (paired) {
    const file = path.join(OUT, "verify", "results.json");
    const result = readJSON(file);
    if (result) {
      console.log("  Playback report:", path.join(OUT, "verify", "index.html"));
      console.log("  Target:", result.target, "· captured with:", result.player?.version || "no player");
      console.log("  Inspect flags before delivery:", JSON.stringify(result.stats));
    }
  }
  if (opts.pptx) console.log("Playback verification required before release.");
} catch (e) {
  const msg = String(e.message || e);
  setStatus(RUNS, id, { state: "failed", step: "failed", error: msg }, `failed: ${msg.split("\n")[0]}`);
  console.error(`FAILED ${id}\n${msg}`);
  process.exit(1);
}
