// outline edits → what changed. Shared by the editor (change count, highlights) and wait.mjs (the agent's job).
//
// An outline is {story: [{group, label, text, kind?}], scenes: [{key, id, title, visual, voice, dur, cut?, from?}]}. `key` is the scene id for scenes
// that exist, a new key for added ones (id null until the agent makes the composition); `from` is the scene a
// duplicate was copied from; `cut` marks a scene the user removed (kept so it can be restored).

export const FIELDS = { title: "標題", visual: "畫面內容", voice: "旁白 / 講稿", dur: "長度" };

const same = (f, a, b) => (f === "dur" ? Math.abs((+a || 0) - (+b || 0)) < 0.05 : (a || "").trim() === (b || "").trim());

export function outlineDiff(base, target) {
  const empty = { story: null, removed: [], added: [], changed: [], reordered: false, count: 0 };
  if (!base || !target) return empty;
  const b = new Map(base.scenes.map((s) => [s.key, s]));
  const live = target.scenes.filter((s) => !s.cut);
  const removed = base.scenes.filter((s) => !live.some((t) => t.key === s.key));
  const added = [];
  live.forEach((s, i) => { if (!b.has(s.key)) added.push({ ...s, after: i ? live[i - 1].key : null }); });
  const changed = [];
  for (const s of live) {
    const o = b.get(s.key);
    if (!o) continue;
    const fields = {};
    for (const f of Object.keys(FIELDS)) if (!same(f, o[f], s[f])) fields[f] = [o[f], s[f]];
    if (Object.keys(fields).length) changed.push({ key: s.key, id: s.id, fields });
  }
  const oldOrder = base.scenes.map((s) => s.key).filter((k) => live.some((t) => t.key === k));
  const newOrder = live.filter((s) => b.has(s.key)).map((s) => s.key);
  const reordered = oldOrder.join("\n") !== newOrder.join("\n");
  const bs = storyOf(base), story = storyOf(target).map((it, i) => ({ ...it, old: (bs[i] || {}).text || "" })).filter((it) => !same("text", it.old, it.text));
  const count = removed.length + added.length + changed.reduce((n, c) => n + Object.keys(c.fields).length, 0) + (reordered ? 1 : 0) + story.length;
  return { story: story.length ? story : null, removed, added, changed, reordered, count };
}
// the story items (an older outline kept the story as one text)
export const storyOf = (o) => (Array.isArray(o && o.story) ? o.story : o && o.story ? [{ group: "", label: "整體故事", text: String(o.story) }] : []);
export function storyItemChanged(base, target, i) {
  const a = storyOf(base)[i], b = storyOf(target)[i];
  return !same("text", a && a.text, b && b.text);
}

// is this field of this card different from the base?
export function fieldChanged(base, s, f) {
  const o = base && base.scenes.find((x) => x.key === s.key);
  return !o || !same(f, o[f], s[f]);
}
