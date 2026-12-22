// edits → CSS. Shared by the editor (live preview, in the browser) and build.mjs (baked into each composition).
//
// Every element edit is scoped to its scene: `root` is the innermost element carrying data-composition-id="<scene>"
// (the template's own root when it has one, otherwise the Hyperframes host div), so the same selector matches both in
// a scene loaded on its own (editor, research-talk) and in the whole video page (hyperframes render).
//
// Layout uses the CSS `translate` property, which is separate from `transform`, so GSAP / renderFrame keep animating
// the element and the whole animation is shifted. width / height / opacity / transform / clip-path are forced with
// !important, which beats the inline styles the timeline writes.

export function sceneRoot(scene) {
  const a = `[data-composition-id="${scene}"]`;
  return `${a}:not(:has(${a}))`;
}

export function fullSelector(scene, sel) {
  return sel === ":root" ? sceneRoot(scene) : `${sceneRoot(scene)} ${sel}`;
}

const num = (v) => Math.round(v * 10) / 10;

export function ruleFor(e) {
  const d = [];
  if (/^#[a-f0-9]{6}$/i.test(e.border)) d.push(`border-color: ${e.border} !important`);
  if (e.dx || e.dy) d.push(`translate: ${num(e.dx || 0)}px ${num(e.dy || 0)}px !important`);
  if (e.w != null) d.push(`width: ${num(e.w)}px !important`, "min-width: 0 !important", "max-width: none !important");
  if (e.h != null) d.push(`height: ${num(e.h)}px !important`, "min-height: 0 !important", "max-height: none !important");
  if (e.freeze) {
    const f = e.freeze;
    if (f.opacity != null) d.push(`opacity: ${f.opacity} !important`);
    if (f.transform) d.push(`transform: ${f.transform} !important`);
    if (f.clipPath) d.push(`clip-path: ${f.clipPath} !important`);
    if (f.width) d.push(`width: ${f.width} !important`);
    if (f.visibility) d.push(`visibility: ${f.visibility} !important`);
  }
  if (e.hidden) d.push("visibility: hidden !important", "opacity: 0 !important");
  return d.length ? `${fullSelector(e.scene, e.sel)} { ${d.join("; ")}; }` : "";
}

// all rules for one scene (or for every scene when scene is omitted)
export function cssFor(edits, scene) {
  const els = Object.values((edits && edits.elements) || {}).filter((e) => !scene || e.scene === scene);
  const rules = els.map(ruleFor).filter(Boolean);
  return rules.length ? `/* edit-studio edits */\n${rules.join("\n")}\n` : "";
}

export const elementKey = (scene, sel) => `${scene}|${sel}`;

// remove element edits (keys "<scene>|<sel>") from a draft or a request's edits, and from its groups
export function dropEdits(d, gone) {
  if (!d) return [];
  const hit = [...gone].filter((k) => d.elements && d.elements[k]);
  for (const k of gone) if (d.elements) delete d.elements[k];
  for (const [gid, g] of Object.entries(d.groups || {})) {
    g.members = g.members.filter((m) => !gone.has(elementKey(g.scene, m.sel)));
    if (g.members.length < 2) delete d.groups[gid];
  }
  return hit;
}
