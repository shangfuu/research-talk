// edit-studio · report progress of a run to the editor page.
// usage: node status.mjs --run <id> [--runs <dir>] (--step "<what>" | --done | --fail "<why>")
import { parseArgs, findRuns, setStatus } from "./lib.mjs";

const args = parseArgs(process.argv.slice(2));
const RUNS = findRuns(args);
const id = args.run;
if (!id) { console.error("--run <id> is required"); process.exit(2); }
if (args.fail) {
  const why = typeof args.fail === "string" ? args.fail : "failed";
  setStatus(RUNS, id, { state: "failed", step: "failed", error: why }, `failed: ${why}`);
} else if (args.done) {
  setStatus(RUNS, id, { state: "done", step: "done" }, "done");
} else if (typeof args.step === "string") {
  setStatus(RUNS, id, { state: "working", step: args.step }, args.step);
} else {
  console.error('pass --step "<what>", --done or --fail "<why>"');
  process.exit(2);
}
console.log(`${id}: ok`);
