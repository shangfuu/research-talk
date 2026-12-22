import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = file => readFileSync(file, "utf8");
const skills = readdirSync(resolve(root, "skills")).filter(name =>
  existsSync(resolve(root, "skills", name, "SKILL.md")));
assert.deepEqual(skills.sort(), ["edit-studio", "research-talk"]);

for (const name of ["README.md", ...skills.flatMap(skill =>
  ["SKILL.md", "README.md"].map(file => `skills/${skill}/${file}`).filter(file => existsSync(resolve(root, file))))]) {
  const file = resolve(root, name);
  const text = read(file);
  for (const [, link] of text.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^https?:/.test(link)) continue;
    const [path, anchor] = link.split("#");
    const target = path ? resolve(dirname(file), path) : file;
    assert.ok(existsSync(target), `${name} links to missing file ${link}`);
    if (anchor) {
      const headings = [...read(target).matchAll(/^#+ (.+)$/gm)]
        .map(([, title]) => title.toLowerCase().replace(/[^\w -]/g, "").replaceAll(" ", "-"));
      assert.ok(headings.includes(anchor), `${name} links to missing heading ${link}`);
    }
  }
}
assert.match(read(resolve(root, "README.md")), /\n\nhttps:\/\/github\.com\/user-attachments\/assets\/[a-f0-9-]{36}\n\n/);
console.log("Checked README video markup, skill directories and local links.");
