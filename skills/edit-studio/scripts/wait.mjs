// edit-studio · wait for the user to press 執行 / Run in the editor, then hand the run to the agent.
//
// Blocks until a run is queued (or --timeout seconds pass, default 480, to stay under agents' command time limits),
// claims it, copies its base version into <runs>/<id>/project/, screenshots every prompt's element, and prints what
// the agent has to do. Exit code 0; the first output line says what happened:
//   RUN <id> ...      a run to handle now
//   WAITING ...       nothing yet — run this command again
//   QUIT ...          the user pressed 結束 studio — the server has stopped; stop waiting
//   PAGE CLOSED ...   the editor tab was closed — stop waiting and ask the user (continue or end)
//   SERVER DOWN ...   the editor server is not running — stop waiting and tell the user
//
// usage: node wait.mjs [--runs <dir>] [--timeout 480]
import fs from "node:fs";
import path from "node:path";
import { parseArgs, readJSON, writeJSON, findRuns, runIds, setStatus, copyDir, readProject, scenePage, loadPuppeteer, findChrome, HERE, pidAlive, studioFiles } from "./lib.mjs";
import { fullSelector } from "../ui/edits-css.js";
import { syncMedia } from "../ui/media.js";
import { outlineDiff, FIELDS } from "../ui/outline.js";

const args = parseArgs(process.argv.slice(2));
const RUNS = findRuns(args);
const TIMEOUT = +(args.timeout || 480) * 1000;
const S = HERE;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function find(states) {
  for (const id of runIds(RUNS)) {
    const st = readJSON(path.join(RUNS, id, "status.json"), {});
    if (states.includes(st.state)) return { id, st };
  }
  return null;
}

const F = studioFiles(RUNS);
const WAIT = `node ${path.join(S, "wait.mjs")} --runs ${RUNS}`;
const server = () => readJSON(F.server);
const URL_ = () => (server() || {}).url || "(server not running)";
const CLOSED_GRACE = 15e3, SILENT = 180e3; // a reload sends "closed" and is back within seconds; hidden tabs poll ~once a minute

// tell the page an agent is waiting (cleared when this process ends)
writeJSON(F.agent, { pid: process.pid, since: new Date().toISOString() });
const clearAgent = () => { const a = readJSON(F.agent); if (a && a.pid === process.pid) fs.rmSync(F.agent, { force: true }); };
process.on("exit", clearAgent);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => process.exit(130));

function stopReason() {
  if (fs.existsSync(F.quit)) return "quit";
  const sv = server();
  if (!sv || !pidAlive(sv.pid)) return "down";
  const pr = readJSON(F.presence, {});
  const now = Date.now();
  if (pr.closedAt && pr.closedAt >= (pr.lastSeen || 0) - 2000 && now - pr.closedAt > CLOSED_GRACE) return "closed";
  if (pr.lastSeen && now - pr.lastSeen > SILENT) return "closed";
  return null;
}

// a run the agent claimed earlier but did not finish (the agent was interrupted): hand it out again
let job = find(["claimed", "working"]);
let resumed = !!job;
const t0 = Date.now();
while (!job) {
  job = find(["queued"]);
  if (job) break;
  const why = stopReason();
  if (why === "quit") {
    console.log("QUIT — the user pressed 結束 studio; the editor server has stopped. Stop waiting and tell the user the studio is closed.");
    console.log(`Every version is kept in ${RUNS}; starting serve.mjs with --runs ${RUNS} continues from there.`);
    process.exit(0);
  }
  if (why === "down") {
    console.log("SERVER DOWN — the editor server is not running (it was stopped or crashed). Stop waiting and tell the user.");
    console.log(`To continue, start it again: node ${path.join(S, "serve.mjs")} --runs ${RUNS}   (then run wait.mjs again)`);
    process.exit(0);
  }
  if (why === "closed") {
    console.log(`PAGE CLOSED — the editor tab was closed. Stop waiting and ask the user whether to continue or end.`);
    console.log(`The server is still running: ${URL_()}`);
    console.log(`  continue: open that URL for them (or they open it), then run: ${WAIT}`);
    console.log(`  end:      stop the server process (pid ${(server() || {}).pid})`);
    process.exit(0);
  }
  if (Date.now() - t0 > TIMEOUT) {
    console.log(`WAITING — no run yet (editor: ${URL_()}). Run this same command again to keep waiting:`);
    console.log(`  ${WAIT}`);
    process.exit(0);
  }
  await sleep(1000);
}

const { id } = job;
const dir = path.join(RUNS, id);
const req = readJSON(path.join(dir, "request.json"));
const project = path.join(dir, "project");

// a run claimed earlier may have stopped half-way through the copy: copy again unless the agent had started on it
const fresh = !resumed || job.st.state === "claimed";
if (fresh) {
  setStatus(RUNS, id, { state: "claimed", step: "copying the base version" }, "claimed by the agent");
  copyDir(path.join(RUNS, req.base, "project"), project);
  setStatus(RUNS, id, { step: "preparing prompts" });
}

// screenshot of each prompt's element(s) at its moment, outlined in red
const prompts = req.prompts || [];
const sels = (p) => (p.sels && p.sels.length ? p.sels : [p.sel]);
const shots = path.join(dir, "shots");
if (prompts.length && fresh) {
  fs.mkdirSync(shots, { recursive: true });
  const puppeteer = loadPuppeteer();
  const chrome = findChrome();
  if (puppeteer && chrome) {
    const proj = readProject(project);
    const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--allow-file-access-from-files", "--no-sandbox"] });
    try {
      for (const [i, p] of prompts.entries()) {
        const sc = proj.scenes.find((s) => s.id === p.scene);
        if (!sc) continue;
        const file = path.join(project, `.studio-shot-${p.scene}.html`);
        const outline = sels(p).map((x) => fullSelector(p.scene, x)).join(", ");
        fs.writeFileSync(file, scenePage(proj, p.scene, { head: p.whole ? "" : `<style>${outline} { outline: 6px solid #ff2d55 !important; outline-offset: 4px; }</style>` }));
        const page = await browser.newPage();
        try {
          await page.setViewport({ width: 1920, height: 1080 });
          await page.goto("file://" + file, { waitUntil: "load", timeout: 60000 });
          await page.evaluate(() => window.__pptxReady || true);
          await page.waitForFunction((k) => !!(window.__timelines && window.__timelines[k]), { timeout: 30000, polling: 100 }, p.scene);
          await page.evaluate((k, t) => { window.__timelines[k].seek(t, false); }, p.scene, Math.max(0, p.t - sc.start));
          await page.evaluate(`(${syncMedia})(document, ${Math.max(0, p.t - sc.start)}, false)`);
          await sleep(150);
          await page.screenshot({ path: path.join(shots, `p${i + 1}.png`) });
        } catch (e) {
          console.error(`(screenshot for prompt ${i + 1} failed: ${e.message})`);
        } finally {
          await page.close();
          fs.rmSync(file, { force: true });
        }
      }
    } finally {
      await browser.close();
    }
  }
}
const todo = [prompts.length ? `${prompts.length} prompt(s)` : "", req.outline ? "the outline" : ""].filter(Boolean).join(" + ");
setStatus(RUNS, id, { state: "working", step: todo ? `applying ${todo}` : "building" });

// the outline the user wants; the agent fills in the id of every scene it adds, build.mjs checks it against the project
const outlineFile = path.join(dir, "outline.json");
if (req.outline && fresh) writeJSON(outlineFile, req.outline.target);

// ---------------- what the agent does now ----------------
const proj = readProject(project);
const status = `node ${path.join(S, "status.mjs")} --runs ${RUNS} --run ${id}`;
console.log(`RUN ${id}${resumed ? " (resumed — it was claimed before and not finished)" : ""} · base ${req.base} · video ${req.options.video ? "yes" : "no"} · pptx ${req.options.pptx ? "yes" : "no"}`);
if (req.note) console.log(`note from the user: ${req.note}`);
console.log(`project copy for this version: ${project}`);
console.log("Edit only files inside that copy. Layout / hide / freeze / stops / notes are already in request.json and get applied by build.mjs — do not apply them yourself.");
if (prompts.length) {
  const report = path.join(RUNS, req.base, "out", "verify", "results.json");
  if (fs.existsSync(report)) console.log("Base playback diagnostics (inspect for verification fixes): " + report);
  console.log(`\nPROMPTS (${prompts.length}) — change the composition source so each one is done:`);
  prompts.forEach((p, i) => {
    const sc = proj.scenes.find((s) => s.id === p.scene);
    const shot = path.join(shots, `p${i + 1}.png`);
    console.log(`\n${i + 1}. scene "${p.scene}"${p.whole ? " — WHOLE PAGE" : ""} · file ${sc ? path.join(project, sc.src) : "(scene not found)"}`);
    const ss = sels(p);
    if (p.whole) console.log("   applies to the whole scene, not one element: layout, styling, content and motion of anything in it may change");
    else console.log(`   ${ss.length > 1 ? `elements (${ss.length}, treat them together${p.group ? ` — group "${p.group}"` : ""})` : "element"}: ${p.label || ""}`);
    if (!p.whole) for (const x of ss) console.log(`   selector: ${fullSelector(p.scene, x)}`);
    console.log(`   time: ${p.t.toFixed(2)} s in the video (${sc ? (p.t - sc.start).toFixed(2) : "?"} s into the scene)`);
    if (fs.existsSync(shot)) console.log(`   screenshot${p.whole ? " (the page at that moment)" : " (outlined in red)"}: ${shot}`);
    console.log(`   request: ${p.text}`);
  });
  // layout edits the user already made on these scenes: build.mjs applies them on top of whatever the agent changes
  const touched = new Set(prompts.map((p) => p.scene));
  const lay = Object.entries((req.edits && req.edits.elements) || {}).filter(([, e]) => touched.has(e.scene));
  if (lay.length) {
    const what = (e) => [e.dx || e.dy ? `move (${e.dx || 0}, ${e.dy || 0})` : "", e.w != null ? `w ${e.w}` : "", e.h != null ? `h ${e.h}` : "", e.hidden ? "hidden" : "", e.freeze ? "animation off" : ""].filter(Boolean).join(", ");
    console.log(`\nLAYOUT EDITS on these scenes (CSS that build.mjs adds on top of the source; the user made them in the page):`);
    for (const [k, e] of lay) console.log(`   "${k}"  ${what(e)}`);
    console.log("   If you fold one into the source (e.g. the user resized a box and asks you to refine it), or your change removes or");
    console.log("   renames the element it points at, drop it so it is not applied on top / carried into the next version:");
    console.log(`     node ${path.join(S, "drop-edit.mjs")} --runs ${RUNS} --run ${id} "<scene>|<selector>" ...`);
  }
  console.log("\nKeep the scene's timeline registration (window.__timelines[...]) and its duration unchanged.");
  console.log(`After each prompt:  ${status} --step "prompt <n>/${prompts.length} done: <what you changed>"`);
} else {
  console.log(req.outline ? "\nNo prompts." : "\nNo prompts and no outline changes — nothing to change by hand.");
}
const od = req.outline && outlineDiff(req.outline.base, req.outline.target);
if (od && od.count) {
  const q = (s) => JSON.stringify(String(s ?? ""));
  const name = (s) => `"${s.id || "(new)"}"${s.title && s.title !== s.id ? ` (${s.title})` : ""}`;
  const fileOf = (id) => { const sc = proj.scenes.find((x) => x.id === id); return sc ? path.join(project, sc.src) : "(scene not found)"; };
  console.log(`\nOUTLINE (${od.count} change${od.count > 1 ? "s" : ""}) — the user edited the story outline. Make the project match it:`);
  if (od.story) {
    const dir = od.story.find((it) => it.kind === "direction");
    if (dir) console.log(`\n- DIRECTION for this version, in the user's words (the most important instruction here):\n${dir.text.split("\n").map((l) => "    " + l).join("\n")}`);
    const rest = od.story.filter((it) => it.kind !== "direction");
    if (rest.length) {
      console.log("\n- The overall story (the research plan) changed:");
      for (const it of rest) console.log(`    ${it.group && it.group !== it.label ? `${it.group} › ` : ""}${it.label}: ${q(it.old)}\n      → ${q(it.text)}`);
    }
    console.log("  Re-read the scenes and change their wording, emphasis, order or length so the video tells the story this way; say what you changed.");
  }
  for (const s of od.removed) console.log(`\n- REMOVE scene ${name(s)}: drop its host from index.html (and from the slideshow manifest if there is one).`);
  for (const c of od.changed) {
    console.log(`\n- CHANGE scene "${c.id}" · ${fileOf(c.id)}`);
    for (const [f, [a, b]] of Object.entries(c.fields)) console.log(`    ${FIELDS[f]}: ${f === "dur" ? `${(+a).toFixed(1)} s → ${(+b).toFixed(1)} s` : `${q(a)}\n      → ${q(b)}`}`);
  }
  for (const s of od.added) {
    console.log(`\n- ADD scene after ${s.after ? `"${s.after}"` : "the start"}${s.from ? `, starting as a copy of "${s.from}" (${fileOf(s.from)})` : ""}`);
    console.log(`    title: ${q(s.title)}\n    畫面內容: ${q(s.visual)}\n    旁白 / 講稿: ${q(s.voice)}\n    length: ${(+s.dur).toFixed(1)} s`);
  }
  if (od.reordered || od.added.length || od.removed.length) console.log(`\n- Scene order wanted: ${req.outline.target.scenes.filter((s) => !s.cut).map((s) => s.id || `(new: ${s.title})`).join(" → ")}`);
  console.log(`
How to apply the outline:
- Text changes (title / 畫面內容 / 旁白) mean: change what the scene shows and says to match. 旁白 is the narration / speaker script; if the
  project has voiceover audio or captions for the scene, regenerate or adjust them the way the project made them, or say you could not.
- New scenes: write compositions/<new-id>.html in the same style as the neighbouring scenes (fonts, colours, helpers, motion), register
  window.__timelines["<new-id>"], add its host to index.html, then put the id you chose into "id" of that entry in ${outlineFile}.
- Lay the scenes out back to back in the wanted order with the wanted lengths: update data-start / data-duration in index.html, the
  slideshow manifest (startTime / endTime / fragments) if there is one, and anything else timed to the whole video (music cues,
  narration, captions). Stretch or trim a scene's own timeline to its new length. Stops and notes the user set move with their scene.`);
  console.log(`After the outline:  ${status} --step "outline done: <what you changed>"`);
}
console.log(`\nThen build:  node ${path.join(S, "build.mjs")} --runs ${RUNS} --run ${id}`);
console.log(`If you cannot finish:  ${status} --fail "<why>"`);
console.log(`Afterwards tell the user what changed, then wait again:  ${WAIT}`);
