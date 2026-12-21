// brag-studio · retire layout edits of a run: the agent folded them into the source (so build.mjs must not apply them
// on top), or the element they pointed at is gone. They leave the run's request.json now and the draft when the run is
// done, so the next version does not bring them back.
//
// usage: node drop-edit.mjs --run <id> [--runs <dir>] [--why "<reason>"] "<scene>|<selector>" ...
//        node drop-edit.mjs --run <id> [--runs <dir>] --list
import fs from "node:fs";
import path from "node:path";
import { parseArgs, readJSON, findRuns, dropRunEdits } from "./lib.mjs";

const args = parseArgs(process.argv.slice(2));
const RUNS = findRuns(args);
const id = args.run;
if (!id || !fs.existsSync(path.join(RUNS, id, "request.json"))) { console.error("--run <id> of an existing run is required"); process.exit(2); }
const req = readJSON(path.join(RUNS, id, "request.json"));
const els = (req.edits && req.edits.elements) || {};
const what = (e) => [e.dx || e.dy ? `move (${e.dx || 0}, ${e.dy || 0})` : "", e.w != null ? `w ${e.w}` : "", e.h != null ? `h ${e.h}` : "", e.hidden ? "hidden" : "", e.freeze ? "animation off" : ""].filter(Boolean).join(", ");

if (args.list || !args._.length) {
  const keys = Object.keys(els);
  console.log(keys.length ? `layout edits in ${id}:` : `${id} has no layout edits`);
  for (const k of keys) console.log(`  "${k}"  ${what(els[k])}`);
  if (!args.list) console.log('\nto drop some: node drop-edit.mjs --run ' + id + ' "<scene>|<selector>" ...');
  process.exit(0);
}
const unknown = args._.filter((k) => !els[k]);
if (unknown.length) console.log(`not in ${id}'s edits (ignored): ${unknown.join(", ")}`);
const { hit, late } = dropRunEdits(RUNS, id, args._, typeof args.why === "string" ? args.why : "");
for (const k of hit) console.log(`dropped "${k}"`);
if (late) console.log(`${id} is already done: removed from the saved draft too. If the editor page is open, ask the user to reload it, or the page may save them back.`);
