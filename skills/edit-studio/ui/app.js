// Edit Studio — editor page. Everything the user changes lives in the draft (saved to <runs>/draft.json);
// 執行 queues it as a new version for the agent in the terminal.
import { cssFor, fullSelector, sceneRoot, elementKey, dropEdits } from "./edits-css.js";
import { outlineDiff, fieldChanged, storyOf, storyItemChanged } from "./outline.js";
import { icon, paintIcons } from "./icons.js";
import { tr, setupLanguage, stepLabel } from "./i18n.js";
import { syncMedia } from "./media.js";

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
const api = async (p, opt) => {
  const r = await fetch(p, opt && { method: opt.method, headers: { "content-type": "application/json" }, body: JSON.stringify(opt.body || {}) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};

let S = null;          // server state (runs, busy, agentWaiting, …)
let draft = null;      // the draft being edited
let proj = null;       // scenes / notes of draft.base
let T = 0, TOTAL = 1, K = 1, playing = false, ended = false;
let cur = {};          // the scene loaded in the iframe: {scene, base, win, doc}
// selection: one or more elements of one scene; `group` when it is a saved group
let sel = null;        // {scene, items: [{sel, label}], group: id | null}

// ================= draft helpers =================
const sceneById = (id) => proj.scenes.find((s) => s.id === id);
const sceneEnd = (sc) => sc.start + sc.dur;
const sceneAt = (t) => proj.scenes.find((s) => t >= s.start && t < sceneEnd(s)) || proj.scenes[proj.scenes.length - 1];
const stopsOf = (sc) => (draft.stops[sc.id] || sc.stops).slice().sort((a, b) => a - b);
const splitsOf = (sc) => draft.splits[sc.id] || proj.splits[sc.id] || [];
const allStops = () => proj.scenes.flatMap((sc) => stopsOf(sc).map((t, i) => ({ t, i, scene: sc.id })));
const noteOf = (scene, i) => {
  const d = draft.notes[scene];
  if (d && d[i] != null) return d[i];
  const b = proj.notes[scene];
  return (b && b[i]) || "";
};
const elOf = (scene, s) => draft.elements[elementKey(scene, s)];
const single = () => (sel && sel.items.length === 1 && !sel.group ? sel.items[0] : null);
const groupById = (id) => (draft.groups || {})[id];

const payload = () => { const { elements, groups, stops, splits, notes, prompts, outline } = draft; return { elements, groups, stops, splits, notes, prompts, outline: outline || null }; };
let saveTimer = null;
let saveMessage = null;
function setSaveState(...message) {
  saveMessage = message;
  $("saveState").textContent = tr(...message);
}
function save() {
  setSaveState("未儲存…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try { await api("/api/draft", { method: "PUT", body: payload() }); setSaveState("已儲存"); }
    catch (e) { setSaveState("儲存失敗：{0}", e.message); }
  }, 350);
}
function changed() { save(); injectCSS(); drawBoxes(); renderSide(); renderTimeline(); }

// ================= stage =================
function fit() {
  const box = $("stageBox").getBoundingClientRect();
  K = Math.min(box.width / 1920, box.height / 1080);
  $("stage").style.transform = `translate(${(box.width - 1920 * K) / 2}px, ${(box.height - 1080 * K) / 2}px) scale(${K})`;
}
window.addEventListener("resize", () => { fit(); drawBoxes(); });

function loadScene(id) {
  if (cur.loadingId === id && cur.loading && cur.loadingBase === draft.base) return cur.loading;
  const base = draft.base;
  $("loading").hidden = false;
  const f = $("frame");
  const p = new Promise((ok) => {
    f.onload = async () => {
      const w = f.contentWindow;
      try { await (w.__pptxReady || Promise.resolve()); } catch {}
      for (let i = 0; i < 300 && !(w.__timelines && w.__timelines[id]); i++) await sleep(50);
      try { await w.document.fonts.ready; } catch {}
      if (cur.loading !== p) return ok(); // a newer load took over
      Object.assign(cur, { scene: id, base, win: w, doc: w.document });
      injectCSS();
      $("loading").hidden = true;
      ok();
    };
  });
  Object.assign(cur, { loadingId: id, loadingBase: base, loading: p, scene: null });
  f.src = `/scene/${base}/${encodeURIComponent(id)}?r=${Date.now()}`;
  return p;
}
function injectCSS() {
  if (!cur.doc || !cur.doc.head) return;
  let st = cur.doc.getElementById("__studio_edits");
  if (!st) { st = cur.doc.createElement("style"); st.id = "__studio_edits"; cur.doc.head.appendChild(st); }
  st.textContent = cssFor(draft, cur.scene);
  for (const [el, original] of originals) {
    if (el.ownerDocument !== cur.doc) { originals.delete(el); continue; }
    el.textContent = original;
  }
  for (const e of Object.values(draft.elements)) {
    if (typeof e.text !== "string" || e.scene !== cur.scene) continue;
    const el = findEl(e.scene, e.sel);
    if (!el || el.children.length) continue;
    if (!originals.has(el)) originals.set(el, el.textContent);
    el.textContent = e.text;
  }
}

let view = "slides";
function preview(){
  const movie = $("movie"), src = S.runList.find(r=>r.id===draft.base)?.outputs.video;
  const visible = view !== "slides" && !!src;
  movie.hidden = !visible;
  $("stageBox").hidden = visible && view === "movie";
  $("viewHint").textContent = view==="slides" ? tr("編輯場景") : !src ? tr("尚無此版本影片，顯示場景預覽") :
    view==="compare" ? tr("左側草稿 · 右側 {0} 影片 · 非實機驗證", draft.base) : tr("{0} 影片", draft.base);
  if (visible) {
    if(movie.getAttribute("src")!==src) movie.src=src;
    if(!playing || Math.abs(movie.currentTime-T)>0.2) movie.currentTime=T;
    if(playing && movie.paused) movie.play().catch(()=>{});
  }
  if(!visible || !playing) movie.pause();
}
$("views").onclick = ev=>{
  if(!ev.target.dataset.view || !draft)return;
  view=ev.target.dataset.view;
  for(const b of $("views").querySelectorAll("button")) b.setAttribute("aria-selected",String(b.dataset.view===view));
  preview(); fit(); drawBoxes();
};
// The report describes exported files, never edits waiting in the inspector.
$("verifyBtn").onclick = async () => {
  if (!draft || !S) return;
  const id = draft.base, version = S.runList.find(r => r.id === id);
  if (!version?.outputs.pptx || !version.outputs.video?.endsWith("/talk.mp4")) {
    return toast(tr("先勾選影片和 PPTX，再按執行產生配對檔案。"), 5000);
  }
  if (playing) await togglePlay();
  const d = modal(`<div class="row"><h4>${tr("驗證")} · ${esc(id)}</h4>
    <span class="spacer"></span><button id="checkAgain"></button>
    <button id="closeVerify">${tr("關閉")}</button></div>
    <p class="muted"></p><iframe id="verifyFrame" title="${tr("驗證")}" hidden></iframe>`, true);
  const frame = $("verifyFrame"), check = $("checkAgain"), status = d.querySelector("p");
  const show = url => {
    status.textContent = tr("驗證已輸出的 {0}，不含未輸出的修改。", id);
    check.textContent = url ? tr("重新比對") : tr("開始比對");
    if (url) {
      frame.src = url + "?lang=" + document.documentElement.lang;
      frame.dataset.version = id;
      frame.hidden = false;
    }
  };
  show(version.outputs.verification);
  $("closeVerify").onclick = closeModal;
  check.onclick = async () => {
    check.disabled = true;
    frame.hidden = true;
    status.textContent = tr("正在擷取並比對畫面…");
    try {
      const result = await api("/api/verify", {method:"POST", body:{id}});
      show(result.url);
    } catch (err) { status.textContent = err.message; }
    finally { check.disabled = false; }
  };
};
window.addEventListener("message", async ev => {
  const frame = $("verifyFrame"), item = ev.data;
  if (!frame || frame.hidden || ev.origin !== location.origin || ev.source !== frame.contentWindow ||
      item?.kind !== "verify-fix" || frame.dataset.version !== draft.base || !Number.isFinite(item.time)) return;
  if (sceneAt(item.time)?.id !== item.scene) return;
  closeModal();
  await seek(item.time);
  scenePrompt();
  $("pText").value = tr("請檢查第 {0} 頁 {1} 秒的 {2} 與 MP4 差異。請先查看驗證報告，修正來源並重新驗證，保留原先的講解順序。", item.page, item.time, item.source);
});

let seekN = 0, lastScene = null;
async function seek(t) {
  T = clamp(t, 0, TOTAL - 0.001);
  preview();
  const sc = sceneAt(T);
  if (sc.id !== lastScene) { lastScene = sc.id; renderTimeline(); }
  renderTransport();
  const my = ++seekN;
  if (cur.scene !== sc.id || cur.base !== draft.base) await loadScene(sc.id);
  if (my !== seekN || cur.scene !== sc.id) return;
  const tl = cur.win.__timelines && cur.win.__timelines[sc.id];
  try { tl && tl.seek(T - sc.start, false); } catch (e) { console.warn(e); }
  syncMedia(cur.doc, T - sc.start, playing && $("movie").hidden);
  drawBoxes();
  if (notesScene !== sc.id) renderSide(); else markCurrentNote();
}

// ---- elements ----
const rootEl = () => cur.doc.querySelector(sceneRoot(cur.scene)) || cur.doc.body;
function pick(x, y) {
  let el = cur.doc && cur.doc.elementFromPoint(x, y);
  if (!el) return null;
  const root = rootEl();
  return cur.doc.elementsFromPoint(x,y).map(n => n.closest("svg") || n)
    .find(n => root.contains(n) && !isBackground(n)) || null;
}
function selectorFor(el) {
  const root = rootEl();
  if (el === root) return ":root";
  const parts = [];
  for (let n = el; n && n !== root; n = n.parentElement) {
    if (n.id && cur.doc.querySelectorAll(`#${CSS.escape(n.id)}`).length === 1) { parts.unshift(`#${CSS.escape(n.id)}`); return parts.join(" > "); }
    let i = 1;
    for (let s = n.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === n.tagName) i++;
    parts.unshift(`${n.tagName.toLowerCase()}:nth-of-type(${i})`);
  }
  return `> ${parts.join(" > ")}`;
}
function labelFor(el) {
  const tag = el.tagName.toLowerCase();
  const cls = typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/)[0] : "";
  const text = (el.textContent || "").replace(/\s+/g, " ").trim();
  return `${tag}${el.id ? "#" + el.id : cls}${text ? ` 「${text.length > 36 ? text.slice(0, 36) + "…" : text}」` : ""}`;
}
const findEl = (scene, s) => (cur.doc && cur.scene === scene ? cur.doc.querySelector(fullSelector(scene, s)) : null);
const itemOf = (el) => ({ sel: selectorFor(el), label: labelFor(el) });
function groupOf(el) {
  return Object.values(draft.groups || {}).find((g) => g.scene === cur.scene && g.members.some((m) => {
    const n = findEl(g.scene, m.sel);
    return n && (n === el || n.contains(el));
  }));
}
function setSel(s) { if(s) s.items=s.items.filter(i=>!isBackground(findEl(s.scene,i.sel))); sel = s && s.items.length ? s : null; drawBoxes(); renderSide(); }
const selectGroup = (g) => setSel({ scene: g.scene, items: g.members.map((m) => ({ ...m })), group: g.id });
// click: a group member selects its group (double-click / Alt selects the element itself); Shift adds / removes
function clickSelect(el, ev) {
  if (!el) return setSel(null);
  const it = itemOf(el);
  if (ev.shiftKey && sel && sel.scene === cur.scene) {
    const items = sel.items.slice();
    const i = items.findIndex((x) => x.sel === it.sel);
    if (i >= 0) items.splice(i, 1); else items.push(it);
    return setSel({ scene: cur.scene, items, group: null });
  }
  const g = !(ev.altKey || ev.detail >= 2) && groupOf(el);
  if (g) return selectGroup(g);
  setSel({ scene: cur.scene, items: [it], group: null });
}
// right-click keeps the selection when it lands on it: the element itself, or (for a group / multi-selection) inside a member
const isSelected = (el) => sel && sel.scene === cur.scene && sel.items.some((x) => {
  const n = findEl(sel.scene, x.sel);
  return n && (n === el || (sel.items.length > 1 && n.contains(el)));
});

// apply an edit to every selected element
function cleanEdit(e) {
  for (const k of Object.keys(e)) if (e[k] == null || e[k] === false || ((k === "dx" || k === "dy") && e[k] === 0)) delete e[k];
  return Object.keys(e).some((k) => !["scene", "sel", "label"].includes(k));
}
function editItems(fn) {
  if (!sel) return;
  for (const it of sel.items) {
    const key = elementKey(sel.scene, it.sel);
    const e = { scene: sel.scene, sel: it.sel, label: it.label, ...(draft.elements[key] || {}) };
    fn(e, it);
    if (cleanEdit(e)) draft.elements[key] = e; else delete draft.elements[key];
  }
  changed();
}
const updateEl = (patch) => editItems((e) => Object.assign(e, patch));
function freezeOf(el) {
  const cs = cur.win.getComputedStyle(el);
  const f = { opacity: +cs.opacity, transform: cs.transform && cs.transform !== "none" ? cs.transform : "none" };
  if (cs.clipPath && cs.clipPath !== "none") f.clipPath = cs.clipPath;
  if (el.style && el.style.width) f.width = cs.width;
  return f;
}
function freezeNow() {
  editItems((e, it) => { const el = findEl(sel.scene, it.sel); if (el) e.freeze = freezeOf(el); });
  toast(tr("已關閉動畫：維持目前畫面的樣子"));
}
// does the scene's timeline animate this element's size or position itself (an SVG box morphing between regions, a
// bar growing)? A width / height edit is forced with !important for the whole scene, so it stops that animation, and
// a move shifts every position it passes through.
function geomAnim(el) {
  const tl = cur.win && cur.win.__timelines && cur.win.__timelines[cur.scene];
  const out = { size: false, pos: false };
  if (!el || !tl || !tl.getChildren) return out;
  for (const tw of tl.getChildren(true, true, false)) {
    if (!tw.targets || !tw.targets().includes(el)) continue;
    for (const v of [tw.vars || {}, (tw.vars && tw.vars.startAt) || {}]) {
      for (const k of Object.keys(v)) {
        if (/^(width|height|minWidth|minHeight|maxWidth|maxHeight)$/.test(k)) out.size = true;
        else if (/^(left|top|right|bottom)$/.test(k)) out.pos = true;
      }
      for (const k of Object.keys(v.attr || {})) {
        if (/^(width|height|r|rx|ry|points|d|viewBox)$/.test(k)) out.size = true;
        else if (/^(x|y|cx|cy|x1|x2|y1|y2)$/.test(k)) out.pos = true;
      }
    }
  }
  return out;
}
// turn the size / move edit of the selected element into a prompt for this moment, so the agent changes the
// animation instead of the whole scene being pinned to one size
function editToPrompt() {
  const one = single(), e = one && elOf(sel.scene, one.sel);
  if (!e) return;
  const parts = [e.w != null ? tr("寬 {0}px", e.w) : "", e.h != null ? tr("高 {0}px", e.h) : "", e.dx || e.dy ? tr("位移 ({0}, {1})px", e.dx || 0, e.dy || 0) : ""].filter(Boolean).join(tr("、"));
  if (!parts) return;
  draft.prompts.push({ id: Date.now().toString(36), scene: sel.scene, sel: one.sel, sels: [one.sel], label: one.label, group: null, t: +T.toFixed(3),
    text: tr("在 {0} 這一刻，把這個元件調成 {1}。它的大小／位置本來就有動畫：只改這一段，其他時間照原本的動畫。", fmt(T), parts) });
  updateEl({ w: null, h: null, dx: 0, dy: 0 });
  toast(tr("已改成 prompt：執行後由 agent 改這一段的動畫"));
}
const allSel = (pred) => sel && sel.items.every((it) => pred(elOf(sel.scene, it.sel) || {}));

// groups
function makeGroup() {
  if (!sel || sel.items.length < 2) return toast(tr("先用 Shift+點 選兩個以上的元件"));
  const n = Object.keys(draft.groups).length + 1;
  const id = "g" + Date.now().toString(36);
  draft.groups[id] = { id, name: tr("群組 {0}", n), scene: sel.scene, members: sel.items.map((x) => ({ ...x })) };
  sel.group = id;
  changed();
  toast(tr("已建立群組：點任一成員會選到整組，雙擊選單一成員"));
}
function ungroup() {
  if (!sel || !sel.group) return;
  delete draft.groups[sel.group];
  sel.group = null;
  changed();
}

// is the element visible at this moment (not faded out / hidden by itself or an ancestor)?
function shown(el) {
  let o = 1;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const cs = cur.win.getComputedStyle(n);
    if (cs.display === "none" || cs.visibility === "hidden") return false;
    o *= parseFloat(cs.opacity);
    if (o < 0.05) return false;
  }
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}
function rectOf(el) { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }
function union(rs) {
  const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
}
function place(div, r) { Object.assign(div.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }); }
function mark(r, cls, text) {
  const d = document.createElement("div"); d.className = `mark ${cls}`; place(d, r);
  if (text) { const s = document.createElement("span"); s.textContent = text; d.appendChild(s); }
  $("marks").appendChild(d);
}
function drawBoxes() {
  const sb = $("selBox");
  $("marks").innerHTML = "";
  const els = sel && sel.scene === cur.scene ? sel.items.map((x) => findEl(sel.scene, x.sel)).filter(Boolean) : [];
  if (els.length) {
    place(sb, union(els.map(rectOf)));
    sb.hidden = false;
    sb.querySelector(".handle").hidden = els.length !== 1 || !!sel.group;
    sb.querySelector(".tag").textContent = sel.group ? groupById(sel.group).name : els.length > 1 ? tr("{0} 個元件", els.length) : "";
    if (els.length > 1) els.forEach((n) => mark(rectOf(n), "member"));
  } else sb.hidden = true;
  if (!cur.doc) return;
  const selected = new Set(sel ? sel.items.map((x) => x.sel) : []);
  for (const e of Object.values(draft.elements)) {
    if (e.scene !== cur.scene || selected.has(e.sel)) continue;
    const n = findEl(e.scene, e.sel);
    if (n && shown(n)) mark(rectOf(n), "edit");
  }
  for (const g of Object.values(draft.groups || {})) {
    if (g.scene !== cur.scene || (sel && sel.group === g.id)) continue;
    const rs = g.members.map((m) => findEl(g.scene, m.sel)).filter((n) => n && shown(n)).map(rectOf);
    if (rs.length) mark(union(rs), "group", g.name);
  }
  draft.prompts.forEach((p, i) => {
    if (p.scene !== cur.scene || p.whole) return;
    const rs = (p.sels || [p.sel]).map((s) => findEl(p.scene, s)).filter((n) => n && shown(n)).map(rectOf);
    if (rs.length) mark(union(rs), "prompt", tr("P{0} 待處理", i + 1));
  });
}

// ---- box selection ----
// the scene root and anything covering most of the stage (backgrounds, full-frame wrappers) count as empty space
const STAGE_AREA = 1920 * 1080;
function isBackground(el) {
  if (!el || el === rootEl()) return true;
  if (el.closest('[data-locked="true"],[data-role="background"],[data-role="decoration"]')) return true;
  if (el.matches('[data-role="content"],[data-role="focus"]')) return false;
  if (/(^|[\s_-])(bg|background|backdrop|decoration|ground)([\s_-]|$)/i.test(el.id+" "+el.getAttribute("class"))) return true;
  if (el.matches("img,svg,canvas,video,picture")) return false;
  const r = el.getBoundingClientRect();
  const text = [...el.childNodes].some(n=>n.nodeType===3 && n.textContent.trim());
  return !text && (r.width*r.height>=0.4*STAGE_AREA || el.children.length>0 || !parseFloat(cur.win.getComputedStyle(el).borderTopWidth));
}
// elements fully inside the box, visible, not background; an element whose ancestor is also inside is covered by it
function marqueeHits(b) {
  const root = rootEl(), inside = new Set();
  for (const el of root.querySelectorAll("*")) {
    if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
    if (["script", "style", "template", "audio", "source"].includes(el.tagName.toLowerCase())) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.left < b.x - 1 || r.top < b.y - 1 || r.right > b.x + b.w + 1 || r.bottom > b.y + b.h + 1) continue;
    if (isBackground(el) || !shown(el)) continue;
    inside.add(el);
  }
  const top = [...inside].filter((el) => { for (let n = el.parentElement; n && n !== root; n = n.parentElement) if (inside.has(n)) return false; return true; });
  // a pure layout wrapper (no text, background, border or shadow of its own) is replaced by what it holds
  const out = [];
  const take = (el) => {
    const kids = [...el.children].filter((c) => inside.has(c));
    if (kids.length && !ownLook(el)) kids.forEach(take); else out.push(el);
  };
  top.forEach(take);
  return out;
}
function ownLook(el) {
  if (["img", "svg", "canvas", "video", "picture"].includes(el.tagName.toLowerCase())) return true;
  if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return true;
  const cs = cur.win.getComputedStyle(el);
  const bg = cs.backgroundColor;
  if ((bg && bg !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(bg)) || cs.backgroundImage !== "none") return true;
  if (cs.boxShadow !== "none") return true;
  return ["Top", "Right", "Bottom", "Left"].some((k) => parseFloat(cs[`border${k}Width`]) > 0 && cs[`border${k}Style`] !== "none");
}
function marqueeTo(p) {
  const b = { x: Math.min(p.x, drag.p0.x), y: Math.min(p.y, drag.p0.y), w: Math.abs(p.x - drag.p0.x), h: Math.abs(p.y - drag.p0.y) };
  place($("marquee"), b); $("marquee").hidden = false;
  drag.hits = marqueeHits(b);
  $("marks").querySelectorAll(".mark.hit").forEach((n) => n.remove());
  drag.hits.forEach((el) => mark(rectOf(el), "hit"));
}

// ---- mouse on the stage ----
const stagePt = (ev) => { const r = $("stage").getBoundingClientRect(); return { x: (ev.clientX - r.left) / K, y: (ev.clientY - r.top) / K }; };
const overlay = $("overlay");
let drag = null;
overlay.addEventListener("mousemove", (ev) => {
  if (drag || !cur.doc) return;
  const p = stagePt(ev), el = pick(p.x, p.y), hb = $("hoverBox");
  if (el) {
    const g = !ev.altKey && groupOf(el);
    const rs = g ? g.members.map((m) => findEl(g.scene, m.sel)).filter(Boolean).map(rectOf) : [rectOf(el)];
    place(hb, union(rs)); hb.hidden = false;
  } else hb.hidden = true;
});
overlay.addEventListener("mouseleave", () => { $("hoverBox").hidden = true; });
overlay.addEventListener("mousedown", (ev) => {
  if (ev.button !== 0 || !cur.doc) return;
  hideMenu();
  const p = stagePt(ev);
  const onHandle = ev.target.dataset && ev.target.dataset.handle;
  const onSel = ev.target.closest && ev.target.closest("#selBox");
  // drag on the background (or ⌘-drag anywhere) draws a selection box
  if (!onSel && ev.detail < 2 && (ev.metaKey || ev.ctrlKey || isBackground(pick(p.x, p.y)))) {
    drag = { mode: "marquee", p0: p, moved: false, add: ev.shiftKey, base: sel && sel.scene === cur.scene && ev.shiftKey ? sel.items.slice() : [] };
    $("hoverBox").hidden = true;
    ev.preventDefault();
    return;
  }
  if (!onSel || ev.shiftKey || ev.detail >= 2) clickSelect(pick(p.x, p.y), ev);
  if (!sel || ev.shiftKey) return;
  const start = sel.items.map((it) => {
    const el = findEl(sel.scene, it.sel), e = elOf(sel.scene, it.sel) || {}, r = el ? rectOf(el) : { w: 0, h: 0 };
    return { it, dx0: e.dx || 0, dy0: e.dy || 0, w0: e.w ?? ((el && el.offsetWidth) || r.w), h0: e.h ?? ((el && el.offsetHeight) || r.h) };
  });
  drag = { mode: onHandle ? "size" : "move", p0: p, moved: false, reselect: onSel && !onHandle && ev.detail < 2, start };
  ev.preventDefault();
});
window.addEventListener("mousemove", (ev) => {
  if (!drag) return;
  const p = stagePt(ev), dx = p.x - drag.p0.x, dy = p.y - drag.p0.y;
  if (!drag.moved && Math.hypot(dx, dy) < 3) return;
  drag.moved = true;
  if (drag.mode === "marquee") return marqueeTo(p);
  for (const s of drag.start) {
    const key = elementKey(sel.scene, s.it.sel);
    const e = draft.elements[key] || (draft.elements[key] = { scene: sel.scene, sel: s.it.sel, label: s.it.label });
    if (drag.mode === "move") { e.dx = Math.round(s.dx0 + dx); e.dy = Math.round(s.dy0 + dy); }
    else { e.w = Math.max(4, Math.round(s.w0 + dx)); e.h = Math.max(4, Math.round(s.h0 + dy)); }
  }
  injectCSS(); drawBoxes(); fillElPanel();
});
window.addEventListener("mouseup", (ev) => {
  if (!drag) return;
  const d = drag; drag = null;
  if (d.mode === "marquee") {
    $("marquee").hidden = true;
    if (!d.moved) { const p = stagePt(ev); return d.add ? null : clickSelect(pick(p.x, p.y), ev); }
    const items = d.base.slice();
    for (const el of d.hits || []) { const it = itemOf(el); if (!items.some((x) => x.sel === it.sel)) items.push(it); }
    if (d.hits && d.hits.length) toast(`${tr("框選了 {0} 個元件", d.hits.length)}${items.length > 1 ? tr(" · ⌘G 存成群組") : ""}`);
    return setSel(items.length ? { scene: cur.scene, items, group: null } : null);
  }
  if (d.moved) return editItems(() => {});
  if (d.reselect) { const p = stagePt(ev); clickSelect(pick(p.x, p.y), ev); }
});
overlay.addEventListener("contextmenu", (ev) => {
  ev.preventDefault();
  if (!cur.doc) return;
  const p = stagePt(ev), el = pick(p.x, p.y);
  if (!el || el === rootEl()) { setSel(null); return showMenu(ev.clientX, ev.clientY, [[tr("對整頁下 prompt…（P）"), scenePrompt]]); }
  if (!isSelected(el)) clickSelect(el, ev);
  if (!sel) return;
  const frozen = allSel((e) => !!e.freeze), hidden = allSel((e) => !!e.hidden), many = sel.items.length > 1;
  showMenu(ev.clientX, ev.clientY, [
    [tr("對整頁下 prompt…（P）"), scenePrompt],
    "-",
    [frozen ? tr("恢復動畫") : tr("關閉動畫（固定成目前的樣子）"), () => (frozen ? updateEl({ freeze: null }) : freezeNow())],
    [hidden ? tr("取消隱藏") : tr("隱藏"), () => updateEl({ hidden: !hidden })],
    [tr("輸入 prompt…（換特效、改動畫…）"), () => promptDialog()],
    "-",
    sel.group ? [tr("解散群組"), ungroup] : many ? [tr("建立群組"), makeGroup] : null,
    single() ? [tr("選取上一層"), selectParent] : null,
    [many ? tr("重設這些元件") : tr("重設這個元件"), resetSel],
  ].filter(Boolean));
});
function selectParent() {
  const it = single(), el = it && findEl(sel.scene, it.sel);
  if (!el) return;
  const root = rootEl();
  const up = el === root ? root : el.parentElement && root.contains(el.parentElement) ? el.parentElement : root;
  setSel({ scene: cur.scene, items: [itemOf(up)], group: null });
}
function resetSel() {
  if (!sel) return;
  for (const it of sel.items) delete draft.elements[elementKey(sel.scene, it.sel)];
  changed();
}

// ================= menus / dialogs =================
function showMenu(x, y, items) {
  const m = $("menu");
  m.innerHTML = "";
  for (const it of items) {
    if (it === "-") { m.appendChild(document.createElement("hr")); continue; }
    const b = document.createElement("button");
    b.textContent = it[0];
    b.onclick = () => { hideMenu(); it[1](); };
    m.appendChild(b);
  }
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.min(x, innerWidth - r.width - 8)}px`;
  m.style.top = `${Math.min(y, innerHeight - r.height - 8)}px`;
}
function hideMenu() { $("menu").hidden = true; }
window.addEventListener("mousedown", (ev) => { if (!ev.target.closest("#menu")) hideMenu(); });

function modal(html, wide = false) {
  const m = $("modal"), d = m.querySelector(".dialog");
  d.className = "dialog" + (wide ? " wide" : "");
  d.innerHTML = html;
  m.hidden = false;
  return d;
}
function closeModal() { if (ended) return; const m = $("modal"); m.hidden = true; m.querySelector(".dialog").innerHTML = ""; }
$("modal").addEventListener("mousedown", (ev) => { if (ev.target.id === "modal") closeModal(); });

const selLabel = () => (sel.group ? tr("群組「{0}」（{1} 個元件）", groupById(sel.group).name, sel.items.length) : sel.items.length > 1 ? tr("{0} 個元件：{1}", sel.items.length, sel.items.map((x) => x.label).join(tr("、"))) : sel.items[0].label);
function scenePrompt() {
  const sc = sceneAt(T);
  promptDialog(null, { scene: sc.id, sels: [":root"], label: tr("整頁：{0}", titleOf(sc.id)), group: null, whole: true, t: T });
}
function promptDialog(existing, target0) {
  const target = existing || target0 || (sel && { scene: sel.scene, sels: sel.items.map((x) => x.sel), label: selLabel(), group: sel.group ? groupById(sel.group).name : null, t: T });
  if (!target) return;
  const whole = !!target.whole;
  const d = modal(`<h4>${whole ? (existing ? tr("修改整頁 prompt") : tr("新增整頁 prompt")) : (existing ? tr("修改 prompt") : tr("新增 prompt"))}</h4>
    <div class="muted small">${esc(target.label)}<br/>${tr("場景")} ${esc(target.scene)} · ${fmt(existing ? existing.t : T)}</div>
    <textarea id="pText" placeholder="${whole ? tr("例如：整頁改成左右兩欄；背景換成淺色；標題放大、其他縮小；這頁的動畫都改成依序淡入") : tr("例如：這個改成從左邊滑入；打字效果改成淡入；這段動畫拿掉，直接顯示")}">${esc(existing ? existing.text : "")}</textarea>
    <div class="muted small">${whole ? tr("按「執行」後，終端機裡的 agent 會照這段話改整個場景：版面、風格、內容和動畫都可以。") : tr("按「執行」後，終端機裡的 agent 會讀這段話去改這些元件的 HTML / 動畫。")}</div>
    <div class="acts">${existing ? `<button id="pDel" class="danger">${tr("刪除")}</button>` : ""}<button id="pCancel">${tr("取消")}</button><button id="pOk" class="primary" style="width:auto">${tr("儲存")}</button></div>`);
  const ta = d.querySelector("#pText");
  ta.focus();
  d.querySelector("#pCancel").onclick = closeModal;
  if (existing) d.querySelector("#pDel").onclick = () => { draft.prompts = draft.prompts.filter((p) => p !== existing); closeModal(); changed(); };
  d.querySelector("#pOk").onclick = () => {
    const text = ta.value.trim();
    if (!text) return;
    if (existing) existing.text = text;
    else draft.prompts.push({ id: Date.now().toString(36), scene: target.scene, sel: target.sels[0], sels: target.sels, label: target.label, group: target.group, whole: whole || undefined, t: +T.toFixed(3), text });
    closeModal(); changed();
  };
  ta.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) d.querySelector("#pOk").click(); });
}

let toastTimer = null;
function toast(msg, ms = 2800) {
  const t = $("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

// ================= timeline =================
// top row: the whole video, one block per scene (no stops); bottom track: the current scene with its stops
const pctAll = (t) => `${(t / TOTAL) * 100}%`;
const curRange = () => { const sc = sceneAt(T); return [sc.start, sceneEnd(sc)]; };
const pct = (t) => { const [a, b] = curRange(); return `${((t - a) / (b - a)) * 100}%`; };
const timeAtX = (x) => { const r = $("track").getBoundingClientRect(), [a, b] = curRange(); return a + clamp((x - r.left) / r.width, 0, 1) * (b - a); };
function sceneHasChanges(id) {
  return outlineTouches(id) || Object.values(draft.elements).some((e) => e.scene === id) || draft.prompts.some((p) => p.scene === id) || !!draft.stops[id] || !!draft.splits[id] || !!draft.notes[id];
}
function renderTimeline() {
  if (!proj) return;
  const sr = $("scenesRow"), stops = $("stopsRow");
  sr.innerHTML = ""; stops.innerHTML = "";
  const sc0 = sceneAt(T);
  for (const sc of proj.scenes.slice().sort((a, b) => b.dur - a.dur)) {
    const d = document.createElement("div");
    d.className = "scene" + (sc.id === sc0.id ? " cur" : "") + (sceneHasChanges(sc.id) ? " edited" : "");
    d.style.left = pctAll(sc.start); d.style.width = pctAll(sc.dur);
    d.textContent = titleOf(sc.id); d.dataset.id = sc.id;
    d.title = `${titleOf(sc.id)}${titleOf(sc.id) !== sc.id ? ` (${sc.id})` : ""} · ${fmt(sc.start)}–${fmt(sceneEnd(sc))} · ${tr("{0} 步", stopsOf(sc).length)}${sceneHasChanges(sc.id) ? tr(" · 有修改") : ""}`;
    d.onclick = () => seek(sc.id === sc0.id ? T : sc.start);
    sr.appendChild(d);
  }
  const ovh = document.createElement("div"); ovh.id = "ovHead"; ovh.style.left = pctAll(T); sr.appendChild(ovh);
  const splits = splitsOf(sc0);
  stopsOf(sc0).forEach((t, i) => {
    const m = document.createElement("div");
    m.className = "stop" + (splits.includes(i) ? " split" : "") + (Math.abs(t - T) < 0.02 ? " cur" : "");
    m.style.left = pct(t); m.dataset.t = t;
    m.title = `${tr("第 {0} 步", i + 1)} · ${fmt(t)}${splits.includes(i) ? tr(" · 從這裡換新的一頁") : ""}`;
    m.innerHTML = `<span>${i + 1}</span>`;
    m.addEventListener("mousedown", (ev) => stopMouseDown(ev, sc0, i));
    m.addEventListener("contextmenu", (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      showMenu(ev.clientX, ev.clientY, [
        [splits.includes(i) ? tr("取消換頁") : tr("從這一步開始新的一頁"), () => toggleSplit(sc0, i)],
        [tr("刪除這個停點"), () => deleteStop(sc0, i)],
      ]);
    });
    stops.appendChild(m);
  });
  $("trackStart").textContent = fmt(sc0.start);
  $("trackEnd").textContent = fmt(sceneEnd(sc0));
  renderTransport();
}
function renderTransport() {
  $("time").textContent = `${fmt(T)} / ${fmt(TOTAL)}`;
  const sc = sceneAt(T);
  const wp = draft.prompts.filter((p) => p.whole && p.scene === sc.id).length;
  $("sceneName").innerHTML = `<b>${esc(titleOf(sc.id))}</b> · ${tr("第 {0}/{1} 步", stepIndex(sc) + 1, stopsOf(sc).length)}${wp ? ` <span class="pchip">${tr("{0} 個整頁 prompt", wp)}</span>` : ""}`;
  $("playhead").style.left = pct(T);
  const ovh = $("ovHead"); if (ovh) ovh.style.left = pctAll(T);
  document.querySelectorAll("#stopsRow .stop").forEach((d) => d.classList.toggle("cur", Math.abs(+d.dataset.t - T) < 0.02));
}
function setStops(sc, arr) { draft.stops[sc.id] = arr.map((t) => +t.toFixed(3)).sort((a, b) => a - b); }
function stopMouseDown(ev, sc, i) {
  if (ev.button !== 0) return;
  ev.stopPropagation(); ev.preventDefault();
  const x0 = ev.clientX, arr = stopsOf(sc);
  let moved = false;
  const mm = (e) => {
    if (!moved && Math.abs(e.clientX - x0) < 3) return;
    moved = true;
    arr[i] = clamp(timeAtX(e.clientX), sc.start + 0.05, sceneEnd(sc) - 0.05);
    draft.stops[sc.id] = arr.slice();
    seek(arr[i]); renderTimeline();
  };
  const mu = () => {
    window.removeEventListener("mousemove", mm); window.removeEventListener("mouseup", mu);
    if (moved) { setStops(sc, arr); changed(); } else seek(arr[i]);
  };
  window.addEventListener("mousemove", mm); window.addEventListener("mouseup", mu);
}
function deleteStop(sc, i) {
  const arr = stopsOf(sc);
  if (arr.length <= 1) return toast(tr("每個場景至少要有一個停點"));
  arr.splice(i, 1); setStops(sc, arr);
  draft.splits[sc.id] = splitsOf(sc).filter((k) => k !== i).map((k) => (k > i ? k - 1 : k));
  if (draft.notes[sc.id]) draft.notes[sc.id].splice(i, 1);
  changed();
}
function toggleSplit(sc, i) {
  if (i === 0) return toast(tr("第一步本來就是新的一頁"));
  const s = splitsOf(sc);
  draft.splits[sc.id] = s.includes(i) ? s.filter((k) => k !== i) : [...s, i].sort((a, b) => a - b);
  changed();
}
$("addStop").onclick = () => {
  const sc = sceneAt(T);
  const t = clamp(T, sc.start + 0.05, sceneEnd(sc) - 0.05);
  const arr = stopsOf(sc);
  if (arr.some((x) => Math.abs(x - t) < 0.05)) return toast(tr("這裡已經有停點了"));
  setStops(sc, [...arr, t]);
  changed();
};
$("track").addEventListener("mousedown", (ev) => {
  if (ev.button !== 0 || ev.target.closest(".stop")) return;
  const at = (e) => seek(timeAtX(e.clientX));
  at(ev);
  const mu = () => { window.removeEventListener("mousemove", at); window.removeEventListener("mouseup", mu); };
  window.addEventListener("mousemove", at); window.addEventListener("mouseup", mu);
});
function jumpStop(dir) {
  const st = allStops().map((s) => s.t);
  const t = dir > 0 ? st.find((x) => x > T + 0.02) : st.reverse().find((x) => x < T - 0.02);
  if (t != null) seek(t); else seek(dir > 0 ? TOTAL - 0.01 : 0);
}
function jumpScene(dir) {
  const i = proj.scenes.indexOf(sceneAt(T)) + dir;
  if (i >= 0 && i < proj.scenes.length) seek(proj.scenes[i].start);
}
$("prevStop").onclick = () => jumpStop(-1);
$("nextStop").onclick = () => jumpStop(1);
$("prevScene").onclick = () => jumpScene(-1);
$("nextScene").onclick = () => jumpScene(1);
$("play").onclick = () => togglePlay();
async function togglePlay() {
  playing = !playing;
  $("play").innerHTML = icon(playing ? "pause" : "play");
  let last = performance.now();
  while (playing) {
    await new Promise((r) => requestAnimationFrame(r));
    const now = performance.now(), dt = (now - last) / 1000;
    last = now;
    if (!playing) break;
    if (T + dt >= TOTAL - 0.01) { playing = false; break; }
    const before = cur.scene;
    await seek(T + dt);
    if (cur.scene !== before) last = performance.now();
  }
  $("play").innerHTML = icon("play");
  $("movie").pause();
  if (cur.doc) syncMedia(cur.doc, T - sceneAt(T).start, false);
}
window.addEventListener("keydown", (ev) => {
  if (ev.target.closest("input, textarea, select") || !$("modal").hidden) { if (ev.key === "Escape") closeModal(); return; }
  if ((ev.key === "1" || ev.key === "2") && !ev.metaKey && !ev.ctrlKey && !ev.altKey) return setMode(ev.key === "1" ? "stage" : "outline");
  if (mode !== "stage") return;
  if (ev.key === "ArrowRight") { ev.preventDefault(); ev.shiftKey ? jumpScene(1) : jumpStop(1); }
  else if (ev.key === "ArrowLeft") { ev.preventDefault(); ev.shiftKey ? jumpScene(-1) : jumpStop(-1); }
  else if (ev.key === " ") { ev.preventDefault(); togglePlay(); }
  else if (ev.key === "Escape") { setSel(null); hideMenu(); }
  else if ((ev.key === "p" || ev.key === "P") && !ev.metaKey && !ev.ctrlKey && !ev.altKey) { ev.preventDefault(); scenePrompt(); }
  else if ((ev.key === "g" || ev.key === "G") && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); ev.shiftKey ? ungroup() : makeGroup(); }
});

// ================= side panels =================
let notesScene = null;
const originals = new Map();
$("editText").oninput = ev => updateEl({text:ev.target.value});
$("editBorder").oninput = ev => updateEl({border:ev.target.value});
overlay.addEventListener("dblclick",()=>{ if(sel && !$("textRow").hidden) $("editText").select(); });
function fillElPanel() {
  $("elEmpty").hidden = !!sel; $("elBody").hidden = !sel;
  if (!sel) return;
  const one = single(), g = sel.group && groupById(sel.group);
  $("elLabel").textContent = g ? tr("群組（{0} 個元件）", sel.items.length) : one ? one.label : tr("{0} 個元件", sel.items.length);
  $("elSel").textContent = one ? `${sel.scene} · ${one.sel}` : sel.items.map((x) => x.label).join("\n");
  $("grpRow").hidden = !g;
  if (g && document.activeElement !== $("grpName")) $("grpName").value = g.name;
  const node = one && findEl(sel.scene,one.sel);
  $("textRow").hidden = !node || node.children.length || (!node.textContent.trim() && !originals.has(node));
  if (!$("textRow").hidden && document.activeElement !== $("editText")) $("editText").value = node.textContent;
  const style = node && cur.win.getComputedStyle(node);
  $("borderRow").hidden = !style || !parseFloat(style.borderTopWidth);
  if (!$("borderRow").hidden) $("editBorder").value = "#"+style.borderTopColor.match(/\d+/g).slice(0,3).map(x=>Number(x).toString(16).padStart(2,"0")).join("");
  $("posGrid").hidden = !one;
  if (one) {
    const e = elOf(sel.scene, one.sel) || {};
    const set = (id, v) => { const n = $(id); if (document.activeElement !== n) n.value = v ?? ""; };
    set("inDx", e.dx || 0); set("inDy", e.dy || 0); set("inW", e.w); set("inH", e.h);
  }
  const ga = one ? geomAnim(findEl(sel.scene, one.sel)) : { size: false, pos: false };
  const e1 = one ? elOf(sel.scene, one.sel) || {} : {};
  $("elWarn").hidden = !(ga.size || ga.pos);
  if (ga.size || ga.pos) {
    $("elWarnText").textContent = ga.size
      ? tr("這個元件的大小本身就有動畫（例如框從一個地方移到另一個地方）。在這裡改寬高，整個場景都會固定成同一個大小，動畫也會停掉。只想改某一段，請改成 prompt。")
      : tr("這個元件的位置本身就有動畫。在這裡移動，整段動畫經過的每個位置都會一起位移。只想改某一段，請改成 prompt。");
    $("elWarnPrompt").hidden = !(e1.w != null || e1.h != null || e1.dx || e1.dy);
  }
  $("inHidden").checked = allSel((e) => !!e.hidden);
  $("inFreeze").checked = allSel((e) => !!e.freeze);
  $("btnParent").hidden = !one;
  $("btnGroup").hidden = sel.items.length < 2;
  $("btnGroup").textContent = g ? tr("解散群組") : tr("建立群組");
  $("btnReset").textContent = sel.items.length > 1 ? tr("重設全部") : tr("重設");
}
const numIn = (id, key, blankNull) => $(id).addEventListener("input", () => {
  const v = $(id).value.trim();
  updateEl({ [key]: v === "" ? (blankNull ? null : 0) : +v });
});
numIn("inDx", "dx"); numIn("inDy", "dy"); numIn("inW", "w", true); numIn("inH", "h", true);
$("inHidden").onchange = () => updateEl({ hidden: $("inHidden").checked });
$("inFreeze").onchange = () => ($("inFreeze").checked ? freezeNow() : updateEl({ freeze: null }));
$("grpName").addEventListener("input", () => { const g = sel && groupById(sel.group); if (g) { g.name = $("grpName").value || g.name; save(); drawBoxes(); renderChanges(); } });
$("btnParent").onclick = selectParent;
$("btnGroup").onclick = () => (sel && sel.group ? ungroup() : makeGroup());
$("btnPrompt").onclick = () => promptDialog();
$("scenePromptBtn").onclick = scenePrompt;
$("btnReset").onclick = resetSel;
$("elWarnPrompt").onclick = editToPrompt;

function stepIndex(sc) {
  const st = stopsOf(sc);
  const i = st.findIndex((s) => T <= s + 0.02);
  return i < 0 ? st.length - 1 : i;
}
function renderNotes() {
  const sc = sceneAt(T);
  notesScene = sc.id;
  $("notesScene").textContent = titleOf(sc.id);
  const box = $("notesList");
  box.innerHTML = "";
  stopsOf(sc).forEach((t, i) => {
    const d = document.createElement("div");
    d.className = "note"; d.dataset.i = i;
    d.innerHTML = `<div class="h"><span>${tr("第 {0} 步", i + 1)}${splitsOf(sc).includes(i) ? tr(" · 新的一頁") : ""}</span><span class="mono">${fmt(t)}</span></div><textarea rows="2"></textarea>`;
    const ta = d.querySelector("textarea");
    ta.value = noteOf(sc.id, i);
    ta.addEventListener("input", () => {
      const arr = draft.notes[sc.id] || (draft.notes[sc.id] = []);
      arr[i] = ta.value; save(); renderChanges();
    });
    d.querySelector(".h").onclick = () => seek(t);
    box.appendChild(d);
  });
  markCurrentNote();
}
function markCurrentNote() {
  const sc = sceneAt(T), k = stepIndex(sc);
  document.querySelectorAll("#notesList .note").forEach((d) => d.classList.toggle("cur", +d.dataset.i === k));
}
function renderChanges() {
  const box = $("changesList");
  const rows = [];
  for (const g of Object.values(draft.groups || {}))
    rows.push({ kind: tr("群組"), cls: "group", text: `${g.scene} · ${g.name}（${g.members.length}）`, go: () => goItems(g.scene, g.members, null, g.id), del: () => { delete draft.groups[g.id]; if (sel && sel.group === g.id) sel.group = null; changed(); } });
  for (const e of Object.values(draft.elements)) {
    const kinds = [e.dx || e.dy ? tr("移動") : "", e.w != null || e.h != null ? tr("大小") : "", e.hidden ? tr("隱藏") : "", e.freeze ? tr("關閉動畫") : ""].filter(Boolean).join(tr("、"));
    rows.push({ kind: kinds, cls: "", text: `${e.scene} · ${e.label || e.sel}`, go: () => goItems(e.scene, [e]), del: () => { delete draft.elements[elementKey(e.scene, e.sel)]; changed(); } });
  }
  draft.prompts.forEach((p, i) => rows.push({ kind: `P${i + 1} prompt`, cls: "prompt", text: `${p.scene} · ${p.label}${tr("：")}${p.text}`,
    go: () => (p.whole ? (setMode("stage"), seek(p.t)) : goItems(p.scene, (p.sels || [p.sel]).map((s) => ({ sel: s, label: s })), p.t)), edit: () => promptDialog(p),
    del: () => { draft.prompts.splice(i, 1); changed(); } }));
  const od = outlineDiff(proj.outline, draft.outline);
  if (od.count) {
    const parts = [od.story ? tr("故事") : "", od.added.length ? tr("新增 {0}", od.added.length) : "", od.removed.length ? tr("刪除 {0}", od.removed.length) : "",
      od.changed.length ? tr("改 {0} 個場景", od.changed.length) : "", od.reordered ? tr("順序") : ""].filter(Boolean).join(tr("、"));
    rows.unshift({ kind: tr("大綱"), cls: "outline", text: tr("{0} 處：{1}", od.count, parts), go: () => setMode("outline"), del: resetOutline });
  }
  for (const sc of proj.scenes) {
    if (draft.stops[sc.id]) rows.push({ kind: tr("停點"), cls: "", text: `${sc.id}${tr("：")}${tr("{0} 個停點", stopsOf(sc).length)}`, go: () => seek(stopsOf(sc)[0]), del: () => { delete draft.stops[sc.id]; changed(); } });
    if (draft.splits[sc.id]) rows.push({ kind: tr("分頁"), cls: "", text: tr("{0}：從第 {1} 步換頁", sc.id, draft.splits[sc.id].map((k) => k + 1).join(tr("、")) || "—"), go: () => seek(sc.start), del: () => { delete draft.splits[sc.id]; changed(); } });
    if (draft.notes[sc.id] && draft.notes[sc.id].some((n, i) => n != null && n !== ((proj.notes[sc.id] || [])[i] || "")))
      rows.push({ kind: tr("備註"), cls: "", text: `${sc.id}`, go: () => seek(stopsOf(sc)[0]), del: () => { delete draft.notes[sc.id]; changed(); } });
  }
  box.innerHTML = rows.length ? "" : `<div class="empty">${tr("還沒有修改。在畫面上調整元件，或到「大綱」改故事。")}</div>`;
  $("changesCount").hidden = !rows.length; $("changesCount").textContent = rows.length;
  for (const r of rows) {
    const d = document.createElement("div");
    d.className = "change";
    d.innerHTML = `<span class="kind ${r.cls}">${esc(r.kind)}</span><span class="what" title="${esc(r.text)}">${esc(r.text)}</span>${r.edit ? `<button class="ghost" title="${tr("修改")}" aria-label="${tr("修改")}">${icon("pencil", 14)}</button>` : ""}<button title="${tr("移除")}" aria-label="${tr("移除")}" class="ghost danger">${icon("x", 14)}</button>`;
    d.querySelector(".what").onclick = r.go;
    const bs = d.querySelectorAll("button");
    if (r.edit) bs[0].onclick = r.edit;
    bs[bs.length - 1].onclick = r.del;
    box.appendChild(d);
  }
}
async function goItems(scene, items, t, group) {
  const sc = sceneById(scene);
  if (!sc) return;
  await seek(t ?? (sceneAt(T).id === sc.id ? T : stopsOf(sc)[stopsOf(sc).length - 1]));
  const found = items.map((x) => findEl(scene, x.sel)).filter(Boolean);
  if (!found.length) return toast(tr("在目前的畫面找不到這個元件"));
  setSel({ scene, items: found.map(itemOf), group: group || null });
}
function renderSide() { fillElPanel(); renderNotes(); renderChanges(); renderRuns(); }

// ================= runs =================
function renderRuns() {
  if (!S) return;
  const box = $("runsList");
  box.innerHTML = "";
  for (const r of S.runList.slice().reverse()) {
    const d = document.createElement("div");
    const active = ["queued", "claimed", "working"].includes(r.state);
    d.className = "run" + (r.id === draft.base ? " base" : "");
    const stateTxt = { queued: tr("排隊中"), claimed: tr("agent 已接手"), working: tr("處理中"), done: tr("草稿已建立"), failed: tr("失敗") }[r.state] || r.state;
    d.innerHTML = `<div class="h"><span class="id">${r.id}</span><span class="badge ${r.state}">${active ? '<span class="spin"></span> ' : ""}${stateTxt}</span>
        <span class="muted small">${r.base ? tr("基於 {0}", r.base) : tr("原始專案")}</span><span class="spacer"></span>${r.id === draft.base ? `<span class="editing">${tr("編輯中")}</span>` : ""}</div>
      ${r.note ? `<div class="small">${esc(r.note)}</div>` : ""}
      ${r.id !== "v000" ? `<div class="small muted">${tr("{0} 個元件修改 · {1} 個 prompt", r.edits, r.prompts)}${r.outline ? tr(" · 大綱修改") : ""}</div>` : ""}
      ${r.deck ? `<div class="small muted">${tr("pptx：{0} 頁 · {1} 頁有備註 · {2} 次點擊 · {3} 段影片", r.deck.slides, r.deck.notes, r.deck.clicks, r.deck.movies)}${r.deck.pipeline === "research-talk" ? tr(" · 基本 research-talk 輸出") : ""}</div>` : ""}
      ${r.dropped && r.dropped.length ? `<div class="small muted" title="${esc(r.dropped.join("\n"))}">${tr("{0} 個元件修改已併入原始檔或找不到元件，不再套用", r.dropped.length)}</div>` : ""}
      ${active ? `<div class="step">${esc(stepLabel(r.step) || "")}</div>` : ""}
      ${r.state === "failed" && r.error ? `<div class="err">${esc(r.error)}</div>` : ""}
      ${r.log && r.log.length > 1 ? `<details><summary>${tr("紀錄")}</summary><div>${r.log.map((l) => `${l.t.slice(11, 19)} ${esc(l.msg)}`).join("\n")}</div></details>` : ""}
      <div class="acts"></div>`;
    const acts = d.querySelector(".acts");
    if (r.outputs.video) { const b = document.createElement("button"); b.innerHTML = `${icon("film", 14)}${tr("影片")}`; b.onclick = () => showVideo(r); acts.appendChild(b); }
    if (r.outputs.pptx) { const a = document.createElement("a"); a.href = r.outputs.pptx; a.innerHTML = `<button>${icon("download", 14)}pptx</button>`; acts.appendChild(a); }
    if (!active && r.id !== draft.base && r.state !== "queued") {
      const b = document.createElement("button"); b.textContent = tr("載入此版繼續編輯"); b.onclick = () => loadVersion(r.id); acts.appendChild(b);
    }
    box.appendChild(d);
  }
  $("runBtn").disabled = S.busy;
  $("runBtn").innerHTML = S.busy ? `<span class="spin"></span>${tr("處理中…")}` : `${icon("run")}${tr("執行")}`;
  const ag = $("agentState");
  ag.className = "agent " + (S.agentWaiting ? "on" : "off");
  ag.textContent = S.agentWaiting ? tr("agent 等待中") : S.busy ? tr("agent 處理中") : tr("agent 沒在等待");
  ag.title = S.agentWaiting || S.busy ? "" : tr("終端機裡的 agent 目前沒有在等這個頁面。按「執行」後，到終端機請它繼續（例如輸入：繼續 edit-studio）。");
  if (S.busy) ag.className = "agent on";
}
function showVideo(r) {
  const d = modal(`<h4>${r.id}${r.note ? " · " + esc(r.note) : ""}</h4><video src="${r.outputs.video}" controls autoplay></video>
    <div class="acts">${r.outputs.pptx ? `<a href="${r.outputs.pptx}"><button>${icon("download", 14)}pptx</button></a>` : ""}<button id="vClose">${tr("關閉")}</button></div>`, true);
  d.querySelector("#vClose").onclick = closeModal;
}
const dirty = () => !!draft.outline || Object.keys(draft.elements).length || Object.keys(draft.groups || {}).length || draft.prompts.length || Object.keys(draft.stops).length || Object.keys(draft.notes).length;
async function loadVersion(id) {
  if (dirty() && !confirm(tr("載入 {0} 會用那一版的設定取代目前的修改，確定嗎？", id))) return;
  S = await api("/api/load", { method: "POST", body: { id } });
  draft = S.draft;
  await switchBase();
  toast(tr("已載入 {0}", id));
}
$("runBtn").onclick = async () => {
  clearTimeout(saveTimer);
  await api("/api/draft", { method: "PUT", body: payload() });
  try {
    S = await api("/api/run", { method: "POST", body: { video: $("optVideo").checked, pptx: $("optPptx").checked, note: $("runNote").value } });
  } catch (e) { return toast(tr("無法執行：{0}", e.message)); }
  draft = S.draft;
  $("runNote").value = "";
  const id = S.runList[S.runList.length - 1].id;
  toast(S.agentWaiting ? tr("已送出 {0}，agent 會接手", id) : tr("已送出 {0}。agent 目前沒在等待：到終端機請它繼續", id), 5000);
  changed(); renderBanner(); renderOutline();
};
$("quitBtn").onclick = async () => {
  if (S && S.busy && !confirm(tr("還有版本在處理中，確定要結束嗎？（處理中的工作會留在終端機的 agent 那邊）"))) return;
  if (!confirm(tr("結束 Edit Studio？伺服器會關閉，終端機裡的 agent 會停止等待。所有版本都會保留。"))) return;
  clearTimeout(saveTimer);
  try { await api("/api/draft", { method: "PUT", body: payload() }); await api("/api/quit", { method: "POST" }); } catch {}
  ended = true;
  modal(`<h4>${tr("Edit Studio 已結束")}</h4><p>${tr("伺服器已關閉，終端機裡的 agent 會停止等待。所有版本都還在 runs 資料夾裡；之後請 agent 再開一次 edit-studio 就能接著編輯。")}</p><p class="muted">${tr("可以關閉這個分頁了。")}</p>`);
};
function renderBanner() {
  const b = $("banner");
  const r = S && S.runList.find((x) => ["queued", "claimed", "working"].includes(x.state));
  if (!r) { b.hidden = true; return; }
  b.hidden = false; b.className = "";
  b.innerHTML = r.state === "queued"
    ? `<span class="spin"></span> ${r.id}${tr(" 等待 agent 接手")}${S.agentWaiting ? "" : tr("（agent 沒在等待：到終端機請它繼續）")}`
    : `<span class="spin"></span> ${r.id}${tr("：")}${esc(stepLabel(r.step) || tr("處理中"))}`;
}
async function switchBase() {
  $("baseId").textContent = draft.base;
  draft.groups = draft.groups || {};
  proj = await api(`/api/project/${draft.base}`);
  TOTAL = Math.max(...proj.scenes.map(sceneEnd));
  sel = null;
  cur.scene = null;
  lastScene = null;
  await seek(Math.min(T, TOTAL - 0.01));
  renderSide(); renderOutline();
}
async function poll() {
  while (!ended) {
    await sleep(1500);
    let s;
    try { s = await api("/api/state"); } catch { if (!ended) setSaveState("連不到 studio server（已結束？）"); continue; }
    const prev = S;
    S = s;
    if (s.draft.base !== draft.base) { // a run finished: the server moved the draft onto it
      draft.base = s.draft.base; draft.pendingRun = s.draft.pendingRun;
      // edits the agent folded into the source, or that no longer match anything, leave the draft with that run
      const done = s.runList.find((r) => r.id === draft.base);
      const gone = new Set((done && done.dropped) || []);
      if (gone.size) { dropEdits(draft, gone); save(); }
      await switchBase();
      toast(tr("{0} 草稿已載入，待播放驗證", draft.base), 5000);
    } else if (prev && s.draft.pendingRun !== draft.pendingRun) { // a run failed: its prompts came back
      draft.pendingRun = s.draft.pendingRun; draft.prompts = s.draft.prompts; draft.outline = s.draft.outline;
      changed(); renderOutline();
      const f = s.runList.find((r) => r.state === "failed" && !prev.runList.find((x) => x.id === r.id && x.state === "failed"));
      if (f) toast(tr("{0} 失敗：{1}", f.id, (f.error || "").split("\n")[0]), 7000);
    }
    renderRuns(); renderBanner();
  }
}
// closing / reloading the tab: tell the server, so the waiting agent can stop instead of waiting forever
window.addEventListener("pagehide", () => { if (!ended) navigator.sendBeacon("/api/bye", "{}"); });

// ================= outline =================
// The outline: the story (a direction note + the plan's items) and one card per scene, with a rail listing the
// scenes. Editing it never touches the stage preview: on 執行 the agent rewrites, adds, removes and reorders scenes
// to match it (see wait.mjs).
let mode = "stage";
function setMode(m) {
  mode = m;
  document.body.className = `mode-${m}`;
  $("tabStage").setAttribute("aria-selected", m === "stage");
  $("tabOutline").setAttribute("aria-selected", m === "outline");
  localStorage.setItem("edit-studio-mode", m);
  playing = false;
  if (m === "stage") { fit(); drawBoxes(); } else { renderOutline(); }
}
$("tabStage").onclick = () => setMode("stage");
$("tabOutline").onclick = () => setMode("outline");

const clone = (o) => JSON.parse(JSON.stringify(o));
const olWork = () => draft.outline || proj.outline;
const isNewCard = (s) => !proj.outline.scenes.some((b) => b.key === s.key);
const card = (ol, key) => ol.scenes.find((x) => x.key === key);
const SCENE_FIELDS = ["title", "visual", "voice", "dur"];
function titleOf(id) {
  const s = proj && proj.outline && olWork().scenes.find((x) => x.id === id);
  return (s && s.title) || id;
}
function outlineTouches(id) {
  if (!draft.outline) return false;
  const s = draft.outline.scenes.find((x) => x.id === id);
  return !!s && (s.cut || SCENE_FIELDS.some((f) => fieldChanged(proj.outline, s, f)));
}
const cardChanged = (s) => !s.cut && !isNewCard(s) && SCENE_FIELDS.some((f) => fieldChanged(proj.outline, s, f));
// a draft saved before the story became a list of items: start its story from the base
function fixDraftOutline() {
  if (draft.outline && !Array.isArray(draft.outline.story)) draft.outline.story = clone(proj.outline.story);
}
// change the outline; it is dropped from the draft again when it ends up equal to the base
function editOutline(fn) {
  if (!draft.outline) draft.outline = clone(proj.outline);
  fn(draft.outline);
  if (!outlineDiff(proj.outline, draft.outline).count) draft.outline = null;
  save(); renderChanges(); renderTimeline(); outlineStatus();
}
function resetOutline() {
  if (!draft.outline) return;
  draft.outline = null;
  changed(); renderOutline();
  toast(tr("大綱已還原成這一版的樣子"));
}

// textareas grow with their text (CSS field-sizing where the browser has it)
const GROWS = typeof CSS !== "undefined" && CSS.supports && CSS.supports("field-sizing", "content");
function grow(ta) { if (GROWS || !ta.offsetParent) return; ta.style.height = "auto"; ta.style.height = `${Math.min(360, ta.scrollHeight + 2)}px`; }
function growAll() { if (!GROWS) $("outlineView").querySelectorAll("textarea.grow").forEach(grow); }
function textBox(value, { placeholder = "", cls = "", aria = "" } = {}) {
  const ta = document.createElement("textarea");
  ta.className = `grow ${cls}`.trim(); ta.rows = 1; ta.value = value || ""; ta.placeholder = placeholder;
  if (aria) ta.setAttribute("aria-label", aria);
  ta.addEventListener("input", () => grow(ta));
  return ta;
}

function outlineStatus() {
  const o = olWork(), od = outlineDiff(proj.outline, draft.outline);
  const live = o.scenes.filter((s) => !s.cut);
  const total = live.reduce((a, s) => a + (+s.dur || 0), 0), base = proj.outline.scenes.reduce((a, s) => a + (+s.dur || 0), 0);
  $("olSummary").textContent = `${tr("{0} 個場景", live.length)} · ${fmt(total)}${Math.abs(total - base) > 0.05 ? tr("（原本 {0}）", fmt(base)) : ""}${od.count ? tr(" · {0} 處修改", od.count) : ""}`;
  $("olReset").disabled = !draft.outline;
  $("outlineCount").hidden = !od.count; $("outlineCount").textContent = od.count;
  // story marks
  const items = storyOf(o);
  const dirI = items.findIndex((x) => x.kind === "direction");
  const ch = (i) => !!draft.outline && storyItemChanged(proj.outline, draft.outline, i);
  $("olStoryBox").querySelector(".story-dir .chg").hidden = !ch(dirI);
  const planCh = items.some((x, i) => i !== dirI && ch(i));
  $("olPlanMark").hidden = !planCh;
  $("olStoryMark").hidden = !(ch(dirI) || planCh);
  $("olStoryItems").querySelectorAll("[data-i]").forEach((n) => n.classList.toggle("chgd", ch(+n.dataset.i)));
  // rail + cards: numbers, times and marks follow the new order and lengths
  let t = 0, n = 0;
  for (const s of o.scenes) {
    const li = $("olList").querySelector(`.card[data-key="${CSS.escape(s.key)}"]`);
    const ri = $("olRail").querySelector(`.rail-item[data-key="${CSS.escape(s.key)}"]`);
    const d = +s.dur || 0;
    if (ri) {
      ri.classList.toggle("changed", cardChanged(s));
      ri.querySelector(".t").textContent = s.title || tr("（未命名）");
      ri.querySelector(".d").textContent = fmtDur(d);
    }
    if (li) {
      if (!s.cut) { const r = li.querySelector(".c-range"); if (r) r.textContent = `${fmt(t)}–${fmt(t + d)}`; }
      markCard(li, s);
    }
    if (!s.cut) { t += d; n++; }
  }
}
const fmtDur = (d) => (d >= 60 ? `${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, "0")}` : `${d.toFixed(d < 10 ? 1 : 0)}s`);
function markCard(li, s) {
  const isNew = isNewCard(s);
  const ch = (f) => !isNew && !s.cut && fieldChanged(proj.outline, s, f);
  li.classList.toggle("changed", cardChanged(s));
  li.querySelectorAll("textarea[data-f]").forEach((ta) => {
    ta.classList.toggle("chgd", ch(ta.dataset.f));
    ta.closest("label").querySelector(".chg").hidden = !ch(ta.dataset.f);
  });
  const d = li.querySelector(".c-dur"); if (d) d.classList.toggle("chgd", ch("dur"));
}

const planLabel = label => ["名稱", "說明", "整體故事"].includes(label) ? tr(label) : label;
function renderStory() {
  const items = storyOf(olWork());
  const box = $("olStoryItems");
  const dir = $("olDirection"), dirI = items.findIndex((x) => x.kind === "direction");
  if (document.activeElement !== dir) dir.value = dirI >= 0 ? items[dirI].text : "";
  if (box.contains(document.activeElement)) return; // do not rebuild under the cursor
  box.innerHTML = "";
  let group = null, count = 0;
  items.forEach((it, i) => {
    if (it.kind === "direction") return;
    count++;
    if (it.group !== group) {
      group = it.group;
      if (group) { const g = document.createElement("div"); g.className = "grp"; g.textContent = group; box.appendChild(g); }
    }
    const solo = it.label === it.group; // a whole section of text: no label of its own
    if (!solo) { const k = document.createElement("div"); k.className = "k"; k.dataset.i = i; k.textContent = planLabel(it.label); box.appendChild(k); }
    const ta = textBox(it.text, { cls: solo ? "wide" : "", aria: planLabel(it.label) });
    ta.addEventListener("input", () => editOutline((ol) => { ol.story[i].text = ta.value; }));
    box.appendChild(ta);
  });
  $("olPlanCount").textContent = count ? tr("{0} 項", count) : "";
  $("olPlanBox").hidden = !count;
  $("olPlan").textContent = proj.plan ? tr("讀自 {0}；執行後每個版本記在自己的 studio-outline.json。", proj.plan) : tr("沒有找到 research-plan.md，請在上面寫下想怎麼改。");
}

function renderOutline() {
  if (!proj || !proj.outline) return;
  fixDraftOutline();
  const o = olWork();
  renderStory();
  const list = $("olList"), rail = $("olRail");
  list.innerHTML = ""; rail.innerHTML = "";
  list.appendChild(insRow(0));
  let n = 0;
  o.scenes.forEach((s, i) => {
    const isNew = isNewCard(s);
    const num = s.cut ? "–" : ++n;
    // rail line
    const ri = document.createElement("li");
    ri.className = "rail-item" + (s.cut ? " cut" : "") + (isNew ? " new" : "");
    ri.dataset.key = s.key;
    ri.draggable = !s.cut;
    ri.title = s.cut ? tr("執行後會移除") : tr("點一下跳到這個場景 · 拖曳調整順序");
    ri.innerHTML = `<span class="grip">${icon("grip", 14)}</span><span class="n">${num}</span><span class="t"></span><span class="d"></span><span class="dot"></span>`;
    ri.onclick = () => goCard(s.key);
    reorderable(ri, s.key);
    rail.appendChild(ri);
    // card
    const li = document.createElement("li");
    li.className = "card" + (s.cut ? " cut" : "") + (isNew ? " new" : "");
    li.dataset.key = s.key;
    li.innerHTML = `
      <div class="c-top">
        <span class="c-num">${num}</span>
        <input class="c-title" type="text" aria-label="${tr("場景標題")}" placeholder="${tr("場景標題")}" ${s.cut ? "disabled" : ""} />
        <div class="c-meta">
          ${isNew ? `<span class="tag new">${s.from ? tr("複製自 {0}", esc(s.from)) : tr("新場景")}</span>` : `<span class="tag">${esc(s.id)}</span>`}
          ${s.cut ? `<span>${tr("執行後會移除")}</span>` : `<span class="c-range"></span>
          <label class="c-dur"><input type="number" min="0.5" step="0.1" data-f="dur" aria-label="${tr("長度（秒）")}" />${tr("秒")}</label>`}
        </div>
        <div class="c-acts">${s.cut ? `<button class="restore" data-a="restore">${icon("undo", 14)}${tr("復原")}</button>` : `
          ${s.id ? `<button data-a="open" title="${tr("在畫面中看這個場景")}" aria-label="${tr("在畫面中看這個場景")}">${icon("open", 15)}</button>` : ""}
          <button data-a="dup" title="${tr("複製這個場景")}" aria-label="${tr("複製這個場景")}">${icon("copy", 15)}</button>
          <button data-a="del" class="danger" title="${tr("刪除這個場景")}" aria-label="${tr("刪除這個場景")}">${icon("trash", 15)}</button>`}</div>
      </div>
      <div class="c-fields">
        <label><span class="field-label">${tr("畫面內容")} <span class="chg" hidden>${tr("已修改")}</span></span></label>
        <label><span class="field-label">${tr("旁白 / 講稿")} <span class="chg" hidden>${tr("已修改")}</span></span></label>
      </div>`;
    const title = li.querySelector(".c-title");
    title.value = s.title || "";
    title.addEventListener("input", () => editOutline((ol) => { card(ol, s.key).title = title.value; }));
    const [lv, lo] = li.querySelectorAll(".c-fields label");
    for (const [lab, f, ph] of [[lv, "visual", tr("畫面上出現什麼：標題、卡片、數字、示範的操作…")], [lo, "voice", tr("這一段要說的話")]]) {
      const ta = textBox(s[f], { placeholder: ph });
      ta.dataset.f = f;
      ta.addEventListener("input", () => editOutline((ol) => { card(ol, s.key)[f] = ta.value; }));
      lab.appendChild(ta);
    }
    const dur = li.querySelector('input[data-f="dur"]');
    if (dur) {
      dur.value = (+s.dur || 0).toFixed(1);
      dur.addEventListener("input", () => { const v = parseFloat(dur.value); if (v > 0) editOutline((ol) => { card(ol, s.key).dur = +v.toFixed(2); }); });
    }
    li.querySelectorAll("[data-a]").forEach((b) => (b.onclick = () => cardAction(b.dataset.a, s.key)));
    list.appendChild(li);
    list.appendChild(insRow(i + 1));
  });
  outlineStatus();
  requestAnimationFrame(() => { growAll(); trackCurrent(); });
}
function insRow(at) {
  const li = document.createElement("li");
  li.className = "ins";
  li.innerHTML = `<button>${icon("plus", 12)}${tr("在這裡插入場景")}</button>`;
  li.querySelector("button").onclick = () => addScene(at);
  return li;
}
function goCard(key, focus) {
  const c = $("olList").querySelector(`.card[data-key="${CSS.escape(key)}"]`);
  if (!c) return;
  c.scrollIntoView({ block: "start" });
  c.classList.add("flash"); setTimeout(() => c.classList.remove("flash"), 700);
  if (focus) { const t = c.querySelector(".c-title"); t.focus({ preventScroll: true }); t.select(); }
}
function addScene(at, from) {
  const key = "new-" + Date.now().toString(36);
  editOutline((ol) => ol.scenes.splice(at, 0, from
    ? { key, id: null, from: from.id || from.from || null, title: tr("{0}（複本）", from.title), visual: from.visual, voice: from.voice, dur: from.dur }
    : { key, id: null, title: tr("新場景"), visual: "", voice: "", dur: 8 }));
  renderOutline();
  goCard(key, true);
}
function cardAction(a, key) {
  const s = card(olWork(), key);
  if (!s) return;
  if (a === "open") { setMode("stage"); const sc = sceneById(s.id); if (sc) seek(sc.start); return; }
  if (a === "dup") return addScene(olWork().scenes.indexOf(s) + 1, s);
  if (a === "del") {
    if (isNewCard(s)) editOutline((ol) => ol.scenes.splice(ol.scenes.findIndex((x) => x.key === key), 1));
    else { editOutline((ol) => { card(ol, key).cut = true; }); toast(tr("「{0}」執行後會移除；按「復原」可以拿回來", s.title)); }
  }
  if (a === "restore") editOutline((ol) => { delete card(ol, key).cut; });
  const y = $("olMain").scrollTop;
  renderOutline();
  $("olMain").scrollTop = y;
}

// reorder by dragging a line of the rail
let dragKey = null;
function clearDrop() { $("olRail").querySelectorAll(".drop-before, .drop-after").forEach((n) => n.classList.remove("drop-before", "drop-after")); }
function reorderable(el, key) {
  el.addEventListener("dragstart", (ev) => { dragKey = key; el.classList.add("dragging"); ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", key); });
  el.addEventListener("dragend", () => { dragKey = null; el.classList.remove("dragging"); clearDrop(); });
}
function dropAt(ev) {
  const li = ev.target.closest && ev.target.closest(".rail-item");
  if (!li || li.dataset.key === dragKey) return null;
  const r = li.getBoundingClientRect();
  return { li, after: ev.clientY > r.top + r.height / 2 };
}
$("olRail").addEventListener("dragover", (ev) => {
  if (!dragKey) return;
  ev.preventDefault();
  clearDrop();
  const d = dropAt(ev);
  if (d) d.li.classList.add(d.after ? "drop-after" : "drop-before");
});
$("olRail").addEventListener("drop", (ev) => {
  if (!dragKey) return;
  ev.preventDefault();
  const d = dropAt(ev), key = dragKey;
  clearDrop();
  if (!d) return;
  editOutline((ol) => {
    const [m] = ol.scenes.splice(ol.scenes.findIndex((x) => x.key === key), 1);
    let to = ol.scenes.findIndex((x) => x.key === d.li.dataset.key);
    if (d.after) to++;
    ol.scenes.splice(to, 0, m);
  });
  const y = $("olMain").scrollTop;
  renderOutline();
  $("olMain").scrollTop = y;
});

// the rail highlights the card at the top of the main column
function trackCurrent() {
  const main = $("olMain"), top = main.getBoundingClientRect().top + 40;
  let curKey = null;
  for (const c of main.querySelectorAll(".card")) { if (c.getBoundingClientRect().top <= top) curKey = c.dataset.key; else break; }
  const storyOn = !curKey || $("olStoryBox").getBoundingClientRect().bottom > top;
  $("railStory").classList.toggle("on", storyOn);
  $("olRail").querySelectorAll(".rail-item").forEach((r) => r.classList.toggle("on", !storyOn && r.dataset.key === curKey));
}
$("olMain").addEventListener("scroll", () => requestAnimationFrame(trackCurrent), { passive: true });
$("railStory").onclick = () => $("olMain").scrollTo({ top: 0 });
$("olDirection").addEventListener("input", () => editOutline((ol) => { const d = ol.story.find((x) => x.kind === "direction"); if (d) d.text = $("olDirection").value; }));
$("olDirection").classList.add("grow");
$("olDirection").addEventListener("input", () => grow($("olDirection")));
$("olPlanBox").addEventListener("toggle", () => { localStorage.setItem("edit-studio-plan-open", $("olPlanBox").open ? "1" : ""); growAll(); });
$("olPlanBox").open = !!localStorage.getItem("edit-studio-plan-open");
$("olAddEnd").onclick = () => addScene(olWork().scenes.length);
$("olReset").onclick = () => { if (confirm(tr("把大綱還原成這一版的樣子？大綱上的修改都會丟掉。"))) resetOutline(); };

// ================= start =================
(async () => {
  setupLanguage(() => {
    if (saveMessage) setSaveState(...saveMessage);
    if (!proj) return;
    hideMenu();
    $("toast").hidden = true;
    renderTimeline();
    renderSide();
    renderOutline();
    renderBanner();
    preview();
    fit();
    drawBoxes();
  });
  paintIcons();
  S = await api("/api/state");
  draft = S.draft;
  setMode(localStorage.getItem("edit-studio-mode") === "outline" ? "outline" : "stage");
  fit();
  await switchBase();
  renderBanner();
  poll();
})();
