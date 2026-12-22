import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const ui = new URL("../skills/edit-studio/ui/", import.meta.url);
const read = name => readFileSync(new URL(name, ui), "utf8");

function studio(locale, storage = new Map()) {
  const picker = {};
  const title = { data: " 畫面 " };
  const document = {
    documentElement: {},
    getElementById: () => picker,
    querySelectorAll: () => [],
  };
  document.createTreeWalker = () => {
    const nodes = [title];
    return { nextNode: () => nodes.shift() };
  };
  const context = {
    document, navigator: { language: locale }, NodeFilter: { SHOW_TEXT: 4 },
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
  };
  const source = read("i18n.js").replaceAll("export function", "function");
  runInNewContext(source, context);
  context.setupLanguage(() => {});
  return { ...context, picker, title };
}

test("language follows browser, then saved choice, without translating user text", () => {
  const storage = new Map();
  const { picker, title, tr, stepLabel, document } = studio("zh-TW", storage);
  assert.equal(title.data, " 畫面 ");
  assert.equal(stepLabel("applying 2 prompt(s) + the outline"), "正在套用 2 個 prompt 與大綱");
  picker.value = "en";
  picker.onchange();
  assert.equal(document.documentElement.lang, "en");
  assert.equal(title.data, " Stage ");
  assert.equal(tr("整頁：{0}", "畫面 {0}"), "Slide: 畫面 {0}");
  assert.equal(stepLabel("測試"), "測試");
  assert.equal(studio("zh-TW", storage).picker.value, "en");
  picker.value = "zh-Hant";
  picker.onchange();
  assert.equal(title.data, " 畫面 ");
});

test("English covers shell, tooltips, accessibility labels and dynamic messages", () => {
  const { tr } = studio("en-US");
  const html = read("index.html").replace(/<option.*?<\/option>/g, "");
  const keys = [
    ...Array.from(html.matchAll(/>([^<>]+)</g), m => m[1].trim()),
    ...Array.from(html.matchAll(/(?:aria-label|title|placeholder)="([^"]+)"/g), m => m[1]),
    ...Array.from(read("app.js").matchAll(/\btr\("([^"]+)"/g), m => m[1]),
  ];
  for (const key of keys.filter(k => /\p{Script=Han}/u.test(k))) {
    assert.doesNotMatch(tr(key), /\p{Script=Han}/u, key);
    const slots = s => s.match(/\{\d+\}/g)?.sort() || [];
    assert.deepEqual(slots(tr(key)), slots(key), key);
  }
});
