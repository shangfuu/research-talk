// brag studio — editor page. Everything the user changes lives in the draft (saved to <runs>/draft.json);
// 執行 queues it as a new version for the agent in the terminal.
import { cssFor, fullSelector, sceneRoot, elementKey } from "./edits-css.js";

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

const payload = () => { const { elements, groups, stops, splits, notes, prompts } = draft; return { elements, groups, stops, splits, notes, prompts }; };
let saveTimer = null;
function save() {
  $("saveState").textContent = "未儲存…";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try { await api("/api/draft", { method: "PUT", body: payload() }); $("saveState").textContent = "已儲存"; }
    catch (e) { $("saveState").textContent = `儲存失敗：${e.message}`; }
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
}

let seekN = 0, lastScene = null;
async function seek(t) {
  T = clamp(t, 0, TOTAL - 0.001);
  const sc = sceneAt(T);
  if (sc.id !== lastScene) { lastScene = sc.id; renderTimeline(); }
  renderTransport();
  const my = ++seekN;
  if (cur.scene !== sc.id || cur.base !== draft.base) await loadScene(sc.id);
  if (my !== seekN || cur.scene !== sc.id) return;
  const tl = cur.win.__timelines && cur.win.__timelines[sc.id];
  try { tl && tl.seek(T - sc.start, false); } catch (e) { console.warn(e); }
  drawBoxes();
  if (notesScene !== sc.id) renderSide(); else markCurrentNote();
}

// ---- elements ----
const rootEl = () => cur.doc.querySelector(sceneRoot(cur.scene)) || cur.doc.body;
function pick(x, y) {
  let el = cur.doc && cur.doc.elementFromPoint(x, y);
  if (!el) return null;
  const root = rootEl();
  if (!root.contains(el)) el = root;
  return el;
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
function setSel(s) { sel = s && s.items.length ? s : null; drawBoxes(); renderSide(); }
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
  toast("已關閉動畫：維持目前畫面的樣子");
}
const allSel = (pred) => sel && sel.items.every((it) => pred(elOf(sel.scene, it.sel) || {}));

// groups
function makeGroup() {
  if (!sel || sel.items.length < 2) return toast("先用 Shift+點 選兩個以上的元件");
  const n = Object.keys(draft.groups).length + 1;
  const id = "g" + Date.now().toString(36);
  draft.groups[id] = { id, name: `群組 ${n}`, scene: sel.scene, members: sel.items.map((x) => ({ ...x })) };
  sel.group = id;
  changed();
  toast("已建立群組：點任一成員會選到整組，雙擊選單一成員");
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
    sb.querySelector(".tag").textContent = sel.group ? groupById(sel.group).name : els.length > 1 ? `${els.length} 個元件` : "";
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
    if (p.scene !== cur.scene) return;
    const rs = (p.sels || [p.sel]).map((s) => findEl(p.scene, s)).filter((n) => n && shown(n)).map(rectOf);
    if (rs.length) mark(union(rs), "prompt", `P${i + 1} 待處理`);
  });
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
  if (d.moved) return editItems(() => {});
  if (d.reselect) { const p = stagePt(ev); clickSelect(pick(p.x, p.y), ev); }
});
overlay.addEventListener("contextmenu", (ev) => {
  ev.preventDefault();
  if (!cur.doc) return;
  const p = stagePt(ev), el = pick(p.x, p.y);
  if (!el || !isSelected(el)) clickSelect(el, ev);
  if (!sel) return;
  const frozen = allSel((e) => !!e.freeze), hidden = allSel((e) => !!e.hidden), many = sel.items.length > 1;
  showMenu(ev.clientX, ev.clientY, [
    [frozen ? "恢復動畫" : "關閉動畫（固定成目前的樣子）", () => (frozen ? updateEl({ freeze: null }) : freezeNow())],
    [hidden ? "取消隱藏" : "隱藏", () => updateEl({ hidden: !hidden })],
    ["輸入 prompt…（換特效、改動畫…）", () => promptDialog()],
    "-",
    sel.group ? ["解散群組", ungroup] : many ? ["建立群組", makeGroup] : null,
    single() ? ["選取上一層", selectParent] : null,
    ["重設" + (many ? "這些元件" : "這個元件"), resetSel],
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

const selLabel = () => (sel.group ? `群組「${groupById(sel.group).name}」（${sel.items.length} 個元件）` : sel.items.length > 1 ? `${sel.items.length} 個元件：${sel.items.map((x) => x.label).join("、")}` : sel.items[0].label);
function promptDialog(existing) {
  const target = existing || (sel && { scene: sel.scene, sels: sel.items.map((x) => x.sel), label: selLabel(), group: sel.group ? groupById(sel.group).name : null, t: T });
  if (!target) return;
  const d = modal(`<h4>${existing ? "修改" : "新增"} prompt</h4>
    <div class="muted small">${esc(target.label)}<br/>場景 ${esc(target.scene)} · ${fmt(existing ? existing.t : T)}</div>
    <textarea id="pText" placeholder="例如：這個改成從左邊滑入；打字效果改成淡入；這段動畫拿掉，直接顯示">${esc(existing ? existing.text : "")}</textarea>
    <div class="muted small">按「執行」後，終端機裡的 agent 會讀這段話去改這些元件的 HTML / 動畫。</div>
    <div class="acts">${existing ? '<button id="pDel" class="danger">刪除</button>' : ""}<button id="pCancel">取消</button><button id="pOk" class="primary" style="width:auto">儲存</button></div>`);
  const ta = d.querySelector("#pText");
  ta.focus();
  d.querySelector("#pCancel").onclick = closeModal;
  if (existing) d.querySelector("#pDel").onclick = () => { draft.prompts = draft.prompts.filter((p) => p !== existing); closeModal(); changed(); };
  d.querySelector("#pOk").onclick = () => {
    const text = ta.value.trim();
    if (!text) return;
    if (existing) existing.text = text;
    else draft.prompts.push({ id: Date.now().toString(36), scene: target.scene, sel: target.sels[0], sels: target.sels, label: target.label, group: target.group, t: +T.toFixed(3), text });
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
  return Object.values(draft.elements).some((e) => e.scene === id) || draft.prompts.some((p) => p.scene === id) || !!draft.stops[id] || !!draft.splits[id] || !!draft.notes[id];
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
    d.textContent = sc.id; d.dataset.id = sc.id;
    d.title = `${sc.id} · ${fmt(sc.start)}–${fmt(sceneEnd(sc))} · ${stopsOf(sc).length} 步${sceneHasChanges(sc.id) ? " · 有修改" : ""}`;
    d.onclick = () => seek(sc.id === sc0.id ? T : sc.start);
    sr.appendChild(d);
  }
  const ovh = document.createElement("div"); ovh.id = "ovHead"; ovh.style.left = pctAll(T); sr.appendChild(ovh);
  const splits = splitsOf(sc0);
  stopsOf(sc0).forEach((t, i) => {
    const m = document.createElement("div");
    m.className = "stop" + (splits.includes(i) ? " split" : "") + (Math.abs(t - T) < 0.02 ? " cur" : "");
    m.style.left = pct(t); m.dataset.t = t;
    m.title = `第 ${i + 1} 步 · ${fmt(t)}${splits.includes(i) ? " · 從這裡換新的一頁" : ""}`;
    m.innerHTML = `<span>${i + 1}</span>`;
    m.addEventListener("mousedown", (ev) => stopMouseDown(ev, sc0, i));
    m.addEventListener("contextmenu", (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      showMenu(ev.clientX, ev.clientY, [
        [splits.includes(i) ? "取消換頁" : "從這一步開始新的一頁", () => toggleSplit(sc0, i)],
        ["刪除這個停點", () => deleteStop(sc0, i)],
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
  $("sceneName").textContent = `場景 ${sc.id} · 第 ${stepIndex(sc) + 1}/${stopsOf(sc).length} 步`;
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
  if (arr.length <= 1) return toast("每個場景至少要有一個停點");
  arr.splice(i, 1); setStops(sc, arr);
  draft.splits[sc.id] = splitsOf(sc).filter((k) => k !== i).map((k) => (k > i ? k - 1 : k));
  if (draft.notes[sc.id]) draft.notes[sc.id].splice(i, 1);
  changed();
}
function toggleSplit(sc, i) {
  if (i === 0) return toast("第一步本來就是新的一頁");
  const s = splitsOf(sc);
  draft.splits[sc.id] = s.includes(i) ? s.filter((k) => k !== i) : [...s, i].sort((a, b) => a - b);
  changed();
}
$("addStop").onclick = () => {
  const sc = sceneAt(T);
  const t = clamp(T, sc.start + 0.05, sceneEnd(sc) - 0.05);
  const arr = stopsOf(sc);
  if (arr.some((x) => Math.abs(x - t) < 0.05)) return toast("這裡已經有停點了");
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
  $("play").textContent = playing ? "❚❚" : "▶";
  let last = performance.now();
  while (playing) {
    await new Promise((r) => requestAnimationFrame(r));
    const now = performance.now(), dt = (now - last) / 1000;
    last = now;
    if (T + dt >= TOTAL - 0.01) { playing = false; break; }
    const before = cur.scene;
    await seek(T + dt);
    if (cur.scene !== before) last = performance.now();
  }
  $("play").textContent = "▶";
}
window.addEventListener("keydown", (ev) => {
  if (ev.target.closest("input, textarea") || !$("modal").hidden) { if (ev.key === "Escape") closeModal(); return; }
  if (ev.key === "ArrowRight") { ev.preventDefault(); ev.shiftKey ? jumpScene(1) : jumpStop(1); }
  else if (ev.key === "ArrowLeft") { ev.preventDefault(); ev.shiftKey ? jumpScene(-1) : jumpStop(-1); }
  else if (ev.key === " ") { ev.preventDefault(); togglePlay(); }
  else if (ev.key === "Escape") { setSel(null); hideMenu(); }
  else if ((ev.key === "g" || ev.key === "G") && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); ev.shiftKey ? ungroup() : makeGroup(); }
});

// ================= side panels =================
let notesScene = null;
function fillElPanel() {
  $("elEmpty").hidden = !!sel; $("elBody").hidden = !sel;
  if (!sel) return;
  const one = single(), g = sel.group && groupById(sel.group);
  $("elLabel").textContent = g ? `群組（${sel.items.length} 個元件）` : one ? one.label : `${sel.items.length} 個元件`;
  $("elSel").textContent = one ? `${sel.scene} · ${one.sel}` : sel.items.map((x) => x.label).join("\n");
  $("grpRow").hidden = !g;
  if (g && document.activeElement !== $("grpName")) $("grpName").value = g.name;
  $("posGrid").hidden = !one;
  if (one) {
    const e = elOf(sel.scene, one.sel) || {};
    const set = (id, v) => { const n = $(id); if (document.activeElement !== n) n.value = v ?? ""; };
    set("inDx", e.dx || 0); set("inDy", e.dy || 0); set("inW", e.w); set("inH", e.h);
  }
  $("inHidden").checked = allSel((e) => !!e.hidden);
  $("inFreeze").checked = allSel((e) => !!e.freeze);
  $("btnParent").hidden = !one;
  $("btnGroup").hidden = sel.items.length < 2;
  $("btnGroup").textContent = g ? "解散群組" : "建立群組";
  $("btnReset").textContent = sel.items.length > 1 ? "重設全部" : "重設";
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
$("btnReset").onclick = resetSel;

function stepIndex(sc) {
  const st = stopsOf(sc);
  const i = st.findIndex((s) => T <= s + 0.02);
  return i < 0 ? st.length - 1 : i;
}
function renderNotes() {
  const sc = sceneAt(T);
  notesScene = sc.id;
  $("notesScene").textContent = sc.id;
  const box = $("notesList");
  box.innerHTML = "";
  stopsOf(sc).forEach((t, i) => {
    const d = document.createElement("div");
    d.className = "note"; d.dataset.i = i;
    d.innerHTML = `<div class="h"><span>第 ${i + 1} 步${splitsOf(sc).includes(i) ? " · 新的一頁" : ""}</span><span class="mono">${fmt(t)}</span></div><textarea rows="2"></textarea>`;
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
    rows.push({ kind: "群組", cls: "group", text: `${g.scene} · ${g.name}（${g.members.length}）`, go: () => goItems(g.scene, g.members, null, g.id), del: () => { delete draft.groups[g.id]; if (sel && sel.group === g.id) sel.group = null; changed(); } });
  for (const e of Object.values(draft.elements)) {
    const kinds = [e.dx || e.dy ? "移動" : "", e.w != null || e.h != null ? "大小" : "", e.hidden ? "隱藏" : "", e.freeze ? "關閉動畫" : ""].filter(Boolean).join("、");
    rows.push({ kind: kinds, cls: "", text: `${e.scene} · ${e.label || e.sel}`, go: () => goItems(e.scene, [e]), del: () => { delete draft.elements[elementKey(e.scene, e.sel)]; changed(); } });
  }
  draft.prompts.forEach((p, i) => rows.push({ kind: `P${i + 1} prompt`, cls: "prompt", text: `${p.scene} · ${p.label}：${p.text}`,
    go: () => goItems(p.scene, (p.sels || [p.sel]).map((s) => ({ sel: s, label: s })), p.t), edit: () => promptDialog(p),
    del: () => { draft.prompts.splice(i, 1); changed(); } }));
  for (const sc of proj.scenes) {
    if (draft.stops[sc.id]) rows.push({ kind: "停點", cls: "", text: `${sc.id}：${stopsOf(sc).length} 個停點`, go: () => seek(stopsOf(sc)[0]), del: () => { delete draft.stops[sc.id]; changed(); } });
    if (draft.splits[sc.id]) rows.push({ kind: "分頁", cls: "", text: `${sc.id}：從第 ${draft.splits[sc.id].map((k) => k + 1).join("、") || "—"} 步換頁`, go: () => seek(sc.start), del: () => { delete draft.splits[sc.id]; changed(); } });
    if (draft.notes[sc.id] && draft.notes[sc.id].some((n, i) => n != null && n !== ((proj.notes[sc.id] || [])[i] || "")))
      rows.push({ kind: "備註", cls: "", text: `${sc.id}`, go: () => seek(stopsOf(sc)[0]), del: () => { delete draft.notes[sc.id]; changed(); } });
  }
  box.innerHTML = rows.length ? "" : '<div class="muted small">還沒有修改。</div>';
  for (const r of rows) {
    const d = document.createElement("div");
    d.className = "change";
    d.innerHTML = `<span class="kind ${r.cls}">${esc(r.kind)}</span><span class="what">${esc(r.text)}</span>${r.edit ? '<button title="修改">✎</button>' : ""}<button title="移除" class="danger">×</button>`;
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
  if (!found.length) return toast("在目前的畫面找不到這個元件");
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
    const stateTxt = { queued: "排隊中", claimed: "agent 已接手", working: "處理中", done: "完成", failed: "失敗" }[r.state] || r.state;
    d.innerHTML = `<div class="h"><span class="id">${r.id}</span><span class="badge ${r.state}">${active ? '<span class="spin"></span> ' : ""}${stateTxt}</span>
        <span class="muted small">${r.base ? `基於 ${r.base}` : "原始專案"}</span><span class="spacer"></span>${r.id === draft.base ? '<span class="small" style="color:var(--acc)">編輯中</span>' : ""}</div>
      ${r.note ? `<div class="small">${esc(r.note)}</div>` : ""}
      ${r.id !== "v000" ? `<div class="small muted">${r.edits} 個元件修改 · ${r.prompts} 個 prompt</div>` : ""}
      ${active ? `<div class="step">${esc(r.step || "")}</div>` : ""}
      ${r.state === "failed" && r.error ? `<div class="err">${esc(r.error)}</div>` : ""}
      ${r.log && r.log.length > 1 ? `<details><summary>紀錄</summary><div>${r.log.map((l) => `${l.t.slice(11, 19)} ${esc(l.msg)}`).join("\n")}</div></details>` : ""}
      <div class="acts"></div>`;
    const acts = d.querySelector(".acts");
    if (r.outputs.video) { const b = document.createElement("button"); b.textContent = "▶ 影片"; b.onclick = () => showVideo(r); acts.appendChild(b); }
    if (r.outputs.pptx) { const a = document.createElement("a"); a.href = r.outputs.pptx; a.innerHTML = "<button>⬇ pptx</button>"; acts.appendChild(a); }
    if (!active && r.id !== draft.base && r.state !== "queued") {
      const b = document.createElement("button"); b.textContent = "載入此版繼續編輯"; b.onclick = () => loadVersion(r.id); acts.appendChild(b);
    }
    box.appendChild(d);
  }
  $("runBtn").disabled = S.busy;
  $("runBtn").textContent = S.busy ? "處理中…" : "▶ 執行";
  const ag = $("agentState");
  ag.className = "agent " + (S.agentWaiting ? "on" : "off");
  ag.textContent = S.agentWaiting ? "● agent 等待中" : S.busy ? "● agent 處理中" : "○ agent 沒在等待";
  ag.title = S.agentWaiting || S.busy ? "" : "終端機裡的 agent 目前沒有在等這個頁面。按「執行」後，到終端機請它繼續（例如輸入：繼續 brag-studio）。";
  if (S.busy) ag.className = "agent on";
}
function showVideo(r) {
  const d = modal(`<h4>${r.id}${r.note ? " · " + esc(r.note) : ""}</h4><video src="${r.outputs.video}" controls autoplay></video>
    <div class="acts">${r.outputs.pptx ? `<a href="${r.outputs.pptx}"><button>⬇ pptx</button></a>` : ""}<button id="vClose">關閉</button></div>`, true);
  d.querySelector("#vClose").onclick = closeModal;
}
const dirty = () => Object.keys(draft.elements).length || Object.keys(draft.groups || {}).length || draft.prompts.length || Object.keys(draft.stops).length || Object.keys(draft.notes).length;
async function loadVersion(id) {
  if (dirty() && !confirm(`載入 ${id} 會用那一版的設定取代目前的修改，確定嗎？`)) return;
  S = await api("/api/load", { method: "POST", body: { id } });
  draft = S.draft;
  await switchBase();
  toast(`已載入 ${id}`);
}
$("runBtn").onclick = async () => {
  clearTimeout(saveTimer);
  await api("/api/draft", { method: "PUT", body: payload() });
  try {
    S = await api("/api/run", { method: "POST", body: { video: $("optVideo").checked, pptx: $("optPptx").checked, note: $("runNote").value } });
  } catch (e) { return toast(`無法執行：${e.message}`); }
  draft = S.draft;
  $("runNote").value = "";
  const id = S.runList[S.runList.length - 1].id;
  toast(S.agentWaiting ? `已送出 ${id}，agent 會接手` : `已送出 ${id}。agent 目前沒在等待：到終端機請它繼續`, 5000);
  changed(); renderBanner();
};
$("quitBtn").onclick = async () => {
  if (S && S.busy && !confirm("還有版本在處理中，確定要結束嗎？（處理中的工作會留在終端機的 agent 那邊）")) return;
  if (!confirm("結束 brag studio？伺服器會關閉，終端機裡的 agent 會停止等待。所有版本都會保留。")) return;
  clearTimeout(saveTimer);
  try { await api("/api/draft", { method: "PUT", body: payload() }); await api("/api/quit", { method: "POST" }); } catch {}
  ended = true;
  modal(`<h4>brag studio 已結束</h4><p>伺服器已關閉，終端機裡的 agent 會停止等待。所有版本都還在 runs 資料夾裡；之後請 agent 再開一次 brag-studio 就能接著編輯。</p><p class="muted">可以關閉這個分頁了。</p>`);
};
function renderBanner() {
  const b = $("banner");
  const r = S && S.runList.find((x) => ["queued", "claimed", "working"].includes(x.state));
  if (!r) { b.hidden = true; return; }
  b.hidden = false; b.className = "";
  b.innerHTML = r.state === "queued"
    ? `<span class="spin"></span> ${r.id} 等待 agent 接手${S.agentWaiting ? "" : "（agent 沒在等待：到終端機請它繼續）"}`
    : `<span class="spin"></span> ${r.id}：${esc(r.step || "處理中")}`;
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
  renderSide();
}
async function poll() {
  while (!ended) {
    await sleep(1500);
    let s;
    try { s = await api("/api/state"); } catch { if (!ended) $("saveState").textContent = "連不到 studio server（已結束？）"; continue; }
    const prev = S;
    S = s;
    if (s.draft.base !== draft.base) { // a run finished: the server moved the draft onto it
      draft.base = s.draft.base; draft.pendingRun = s.draft.pendingRun;
      await switchBase();
      toast(`${draft.base} 完成，已載入新版本`, 5000);
    } else if (prev && s.draft.pendingRun !== draft.pendingRun) { // a run failed: its prompts came back
      draft.pendingRun = s.draft.pendingRun; draft.prompts = s.draft.prompts;
      changed();
      const f = s.runList.find((r) => r.state === "failed" && !prev.runList.find((x) => x.id === r.id && x.state === "failed"));
      if (f) toast(`${f.id} 失敗：${(f.error || "").split("\n")[0]}`, 7000);
    }
    renderRuns(); renderBanner();
  }
}
// closing / reloading the tab: tell the server, so the waiting agent can stop instead of waiting forever
window.addEventListener("pagehide", () => { if (!ended) navigator.sendBeacon("/api/bye", "{}"); });

// ================= start =================
(async () => {
  S = await api("/api/state");
  draft = S.draft;
  fit();
  await switchBase();
  renderBanner();
  poll();
})();
