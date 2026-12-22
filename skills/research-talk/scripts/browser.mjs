import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

// ---- dependencies: puppeteer-core + a headless Chrome ----
export function loadPuppeteer(PROJ, tools) {
  const tries = [tools, PROJ, process.cwd(), path.join(os.homedir(), ".cache/research-talk")].filter(Boolean);
  for (const d of tries) {
    try { return createRequire(path.join(path.resolve(d), "package.json"))("puppeteer-core"); } catch {}
  }
  throw new Error("puppeteer-core not found — run scripts/setup.sh (installs it into ~/.cache/research-talk)");
}
export function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const roots = [path.join(os.homedir(), ".cache/hyperframes/chrome"), path.join(os.homedir(), ".cache/research-talk/chrome"), path.join(os.homedir(), ".cache/puppeteer")];
  for (const r of roots) {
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
  for (const p of ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"]) if (fs.existsSync(p)) return p;
  throw new Error("no Chrome found — set CHROME=/path/to/chrome or run scripts/setup.sh");
}
