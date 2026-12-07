// brag-studio · wait for the user to press 執行 / Run in the editor, then hand the run to the agent.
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
        fs.writeFileSync(file, scenePage(proj, p.scene, { head: `<style>${outline} { outline: 6px solid #ff2d55 !important; outline-offset: 4px; }</style>` }));
        const page = await browser.newPage();
        try {
          await page.setViewport({ width: 1920, height: 1080 });
          await page.goto("file://" + file, { waitUntil: "networkidle0", timeout: 60000 });
          await page.evaluate(() => window.__pptxReady || true);
          await page.waitForFunction((k) => !!(window.__timelines && window.__timelines[k]), { timeout: 30000, polling: 100 }, p.scene);
          await page.evaluate((k, t) => { window.__timelines[k].seek(t, false); }, p.scene, Math.max(0, p.t - sc.start));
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
setStatus(RUNS, id, { state: "working", step: prompts.length ? `applying ${prompts.length} prompt(s)` : "building" });

// ---------------- what the agent does now ----------------
const proj = readProject(project);
const status = `node ${path.join(S, "status.mjs")} --runs ${RUNS} --run ${id}`;
console.log(`RUN ${id}${resumed ? " (resumed — it was claimed before and not finished)" : ""} · base ${req.base} · video ${req.options.video ? "yes" : "no"} · pptx ${req.options.pptx ? "yes" : "no"}`);
if (req.note) console.log(`note from the user: ${req.note}`);
console.log(`project copy for this version: ${project}`);
console.log("Edit only files inside that copy. Layout / hide / freeze / stops / notes are already in request.json and get applied by build.mjs — do not apply them yourself.");
if (prompts.length) {
  console.log(`\nPROMPTS (${prompts.length}) — change the composition source so each one is done:`);
  prompts.forEach((p, i) => {
    const sc = proj.scenes.find((s) => s.id === p.scene);
    const shot = path.join(shots, `p${i + 1}.png`);
    console.log(`\n${i + 1}. scene "${p.scene}" · file ${sc ? path.join(project, sc.src) : "(scene not found)"}`);
    const ss = sels(p);
    console.log(`   ${ss.length > 1 ? `elements (${ss.length}, treat them together${p.group ? ` — group "${p.group}"` : ""})` : "element"}: ${p.label || ""}`);
    for (const x of ss) console.log(`   selector: ${fullSelector(p.scene, x)}`);
    console.log(`   time: ${p.t.toFixed(2)} s in the video (${sc ? (p.t - sc.start).toFixed(2) : "?"} s into the scene)`);
    if (fs.existsSync(shot)) console.log(`   screenshot (outlined in red): ${shot}`);
    console.log(`   request: ${p.text}`);
  });
  console.log("\nKeep the scene's timeline registration (window.__timelines[...]) and its duration unchanged.");
  console.log(`After each prompt:  ${status} --step "prompt <n>/${prompts.length} done: <what you changed>"`);
} else {
  console.log("\nNo prompts — nothing to change by hand.");
}
console.log(`\nThen build:  node ${path.join(S, "build.mjs")} --runs ${RUNS} --run ${id}`);
console.log(`If you cannot finish:  ${status} --fail "<why>"`);
console.log(`Afterwards tell the user what changed, then wait again:  ${WAIT}`);
