// Chinese source strings double as keys. Substitutions are data, never translation keys.
const english = {
  "驗證": "Verify",
  "驗證已輸出的 {0}，不含未輸出的修改。": "Checking exported version {0}. Unsaved and unrendered changes are excluded.",
  "先勾選影片和 PPTX，再按執行產生配對檔案。": "Select Video and PPTX, then choose Run to build both files.",
  "開始比對": "Start comparison",
  "重新比對": "Re-verify",
  "正在擷取並比對畫面…": "Capturing and comparing frames…",
  "請檢查第 {0} 頁 {1} 秒的 {2} 與 MP4 差異。請先查看驗證報告，修正來源並重新驗證，保留原先的講解順序。": "Check slide {0} at {1}s for the difference between {2} and MP4. Inspect the verification report, correct the source and re-verify while preserving the intended reveal order.",
  "畫面": "Stage",
  "大綱": "Outline",
  "基於": "Based on",
  "結束 studio": "End session",
  "投影片": "Slides",
  "影片": "Video",
  "比對": "Compare",
  "編輯場景": "Editing scene",
  "點數字跳到那一步 · 拖曳移動 · 右鍵：刪除／換頁": "Click a step to jump · Drag to move · Right-click to delete or split",
  "整頁 prompt": "Slide prompt",
  "停點": "Stop",
  "故事大綱": "Story outline",
  "整體故事": "Whole story",
  "新增場景": "Add scene",
  "還原": "Reset",
  "這一版想怎麼改故事": "How should the story change?",
  "已修改": "Edited",
  "計畫內容": "Plan details",
  "元件": "Elements",
  "在畫面上點一個元件來選取；在空白處拖拉可以框選（⌘+拖拉從元件上開始框）；Shift+點／Shift+框 加選；右鍵有更多動作。": "Click an element to select it. Drag on empty space to select several, or hold ⌘ to start on an element. Hold Shift to add to the selection. Right-click for more actions.",
  "文字": "Text",
  "框線顏色": "Border color",
  "群組名稱": "Group name",
  "X 位移": "X offset",
  "Y 位移": "Y offset",
  "寬": "Width",
  "高": "Height",
  "改成 prompt": "Use a prompt",
  "隱藏": "Hide",
  "關閉動畫": "Freeze animation",
  "選取上一層": "Select parent",
  "建立群組": "Group",
  "輸入 prompt…": "Add prompt…",
  "重設": "Reset",
  "拖拉框選 · Shift+點 加減元件 · 群組上雙擊（或 Alt+點）選單一成員 · ⌘G 建立群組": "Drag to select · Shift-click to toggle · Double-click or Alt-click a group member to select it · ⌘G to group",
  "講者備註": "Speaker notes",
  "這一版的修改": "Draft changes",
  "執行": "Run",
  "每次執行都會存成新的版本，不會覆蓋之前的輸出。": "Each run saves a new version and keeps previous outputs.",
  "編輯模式": "Editing mode",
  "畫面：時間軸、元件、停點（1）": "Stage, timeline and stops (1)",
  "大綱：整體故事與每個場景（2）": "Story and scene outline (2)",
  "關閉伺服器，讓終端機裡的 agent 停止等待": "Shut down the server and stop the agent from waiting",
  "場景預覽": "Scene preview",
  "上一個場景（Shift+←）": "Previous scene (Shift+←)",
  "上一個場景": "Previous scene",
  "上一步（←）": "Previous step (←)",
  "上一步": "Previous step",
  "播放 / 暫停（空白鍵）": "Play / Pause (Space)",
  "播放": "Play",
  "下一步（→）": "Next step (→)",
  "下一步": "Next step",
  "下一個場景（Shift+→）": "Next scene (Shift+→)",
  "下一個場景": "Next scene",
  "不選元件，直接說這一整頁要怎麼改（P）": "Describe changes to the entire slide (P)",
  "在目前時間加一個停點": "Add a stop at the current time",
  "整支影片：點場景跳過去": "Click a scene to jump to it",
  "場景列表": "Scene list",
  "把大綱還原成這一版的樣子": "Restore this version’s outline",
  "用自己的話寫給 agent，例如：開場更快進入重點；第三章縮短成一半；最後加一頁總結數字。": "Tell the agent what to change. For example, shorten the opening, cut section three in half and end with a slide of key numbers.",
  "這一版的說明（可不填）": "Version description (optional)",
  "介面語言": "Interface language",
  "自動": "Auto",
  "未儲存…": "Saving…",
  "已儲存": "Saved",
  "尚無此版本影片，顯示場景預覽": "No video for this version. Showing slides.",
  "已關閉動畫：維持目前畫面的樣子": "Animation frozen at the current frame.",
  "已改成 prompt：執行後由 agent 改這一段的動畫": "Converted to a prompt. Run to update this part of the animation.",
  "先用 Shift+點 選兩個以上的元件": "Shift-click to select at least two elements first.",
  "已建立群組：點任一成員會選到整組，雙擊選單一成員": "Grouped. Click to select the group or double-click to select a member.",
  " · ⌘G 存成群組": " · ⌘G to group",
  "對整頁下 prompt…（P）": "Slide prompt… (P)",
  "恢復動畫": "Resume animation",
  "關閉動畫（固定成目前的樣子）": "Freeze animation at this frame",
  "取消隱藏": "Unhide",
  "輸入 prompt…（換特效、改動畫…）": "Prompt for effects or animation…",
  "解散群組": "Ungroup",
  "重設這些元件": "Reset elements",
  "重設這個元件": "Reset element",
  "修改整頁 prompt": "Edit slide prompt",
  "新增整頁 prompt": "Add slide prompt",
  "修改 prompt": "Edit prompt",
  "新增 prompt": "Add prompt",
  "場景": "Scene",
  "例如：整頁改成左右兩欄；背景換成淺色；標題放大、其他縮小；這頁的動畫都改成依序淡入": "Try a two-column layout with a light background, enlarge the title and fade in the elements one by one.",
  "例如：這個改成從左邊滑入；打字效果改成淡入；這段動畫拿掉，直接顯示": "For example, slide in from the left, replace typing with a fade or show the element immediately.",
  "按「執行」後，終端機裡的 agent 會照這段話改整個場景：版面、風格、內容和動畫都可以。": "Choose Run to have the agent update the scene’s layout, style, content or animation.",
  "按「執行」後，終端機裡的 agent 會讀這段話去改這些元件的 HTML / 動畫。": "Choose Run to have the agent edit the selected elements and their animation.",
  "刪除": "Delete",
  "取消": "Cancel",
  "儲存": "Save",
  " · 有修改": " · Edited",
  " · 從這裡換新的一頁": " · New slide starts here",
  "取消換頁": "Remove slide break",
  "從這一步開始新的一頁": "Start a new slide here",
  "刪除這個停點": "Delete stop",
  "每個場景至少要有一個停點": "Each scene needs at least one stop.",
  "第一步本來就是新的一頁": "The first step already starts a slide.",
  "這裡已經有停點了": "There is already a stop here.",
  "重設全部": "Reset all",
  " · 新的一頁": " · New slide",
  "群組": "Group",
  "移動": "Move",
  "大小": "Resize",
  "故事": "Story",
  "順序": "Order",
  "分頁": "Slide break",
  "備註": "Notes",
  "還沒有修改。在畫面上調整元件，或到「大綱」改故事。": "No changes yet. Edit elements on the stage or revise the story in Outline.",
  "修改": "Edit",
  "移除": "Remove",
  "在目前的畫面找不到這個元件": "Element not found in the current scene.",
  "排隊中": "Queued",
  "agent 已接手": "Claimed",
  "處理中": "Working",
  "草稿已建立": "Draft ready",
  "失敗": "Failed",
  "原始專案": "Original project",
  "編輯中": "Editing",
  " · 大綱修改": " · Outline edited",
  " · 基本 research-talk 輸出": " · Basic Research Talk export",
  "紀錄": "Log",
  "載入此版繼續編輯": "Edit this version",
  "處理中…": "Working…",
  "agent 等待中": "Agent ready",
  "agent 處理中": "Agent working",
  "agent 沒在等待": "Agent offline",
  "終端機裡的 agent 目前沒有在等這個頁面。按「執行」後，到終端機請它繼續（例如輸入：繼續 edit-studio）。": "After choosing Run, ask the agent in your terminal to resume Edit Studio.",
  "關閉": "Close",
  "還有版本在處理中，確定要結束嗎？（處理中的工作會留在終端機的 agent 那邊）": "A run is in progress. End the session and leave the work with the terminal agent?",
  "結束 Edit Studio？伺服器會關閉，終端機裡的 agent 會停止等待。所有版本都會保留。": "End Edit Studio? This closes the server and stops the agent from waiting. All versions will be kept.",
  "Edit Studio 已結束": "Edit Studio session ended",
  "伺服器已關閉，終端機裡的 agent 會停止等待。所有版本都還在 runs 資料夾裡；之後請 agent 再開一次 edit-studio 就能接著編輯。": "The server has stopped. Your versions are saved in the runs folder. Ask the agent to reopen Edit Studio to continue.",
  "可以關閉這個分頁了。": "You can close this tab.",
  " 等待 agent 接手": " waiting for the agent",
  "（agent 沒在等待：到終端機請它繼續）": " (ask the agent to resume in your terminal)",
  "連不到 studio server（已結束？）": "Studio server unreachable. Has the session ended?",
  "大綱已還原成這一版的樣子": "Outline restored to this version.",
  "（未命名）": "Untitled",
  "沒有找到 research-plan.md，請在上面寫下想怎麼改。": "No research-plan.md found. Describe your changes above.",
  "執行後會移除": "Will be removed on Run",
  "點一下跳到這個場景 · 拖曳調整順序": "Click to jump to this scene · Drag to reorder",
  "場景標題": "Scene title",
  "新場景": "New scene",
  "長度（秒）": "Duration in seconds",
  "秒": "s",
  "復原": "Restore",
  "在畫面中看這個場景": "Open on stage",
  "複製這個場景": "Duplicate scene",
  "刪除這個場景": "Delete scene",
  "畫面內容": "Visuals",
  "旁白 / 講稿": "Narration / Script",
  "畫面上出現什麼：標題、卡片、數字、示範的操作…": "What appears on screen? Include titles, figures, numbers or actions.",
  "這一段要說的話": "What to say during this scene",
  "在這裡插入場景": "Insert scene here",
  "把大綱還原成這一版的樣子？大綱上的修改都會丟掉。": "Reset the outline to this version? All outline edits will be lost.",
  "名稱": "Name",
  "說明": "Description",
  "草稿已建立，待播放驗證": "Draft ready for playback review",
  "、": ", ",
  "：": ": ",
  "這個元件的大小本身就有動畫（例如框從一個地方移到另一個地方）。在這裡改寬高，整個場景都會固定成同一個大小，動畫也會停掉。只想改某一段，請改成 prompt。": "This element animates its size. Resizing here fixes its size throughout the scene and stops the animation. Use a prompt to change just one segment.",
  "這個元件的位置本身就有動畫。在這裡移動，整段動畫經過的每個位置都會一起位移。只想改某一段，請改成 prompt。": "This element moves during the scene. Moving it here shifts its entire path. Use a prompt to change just one segment.",
  "儲存失敗：{0}": "Save failed: {0}",
  "左側草稿 · 右側 {0} 影片 · 非實機驗證": "Draft on left · {0} video on right · Preview only",
  "{0} 影片": "{0} video",
  "寬 {0}px": "width {0}px",
  "高 {0}px": "height {0}px",
  "位移 ({0}, {1})px": "offset ({0}, {1})px",
  "在 {0} 這一刻，把這個元件調成 {1}。它的大小／位置本來就有動畫：只改這一段，其他時間照原本的動畫。": "At {0}, adjust this element to {1}. Change only this segment and preserve its animation elsewhere.",
  "群組 {0}": "Group {0}",
  "{0} 個元件": "{0} elements",
  "P{0} 待處理": "P{0} pending",
  "框選了 {0} 個元件": "Selected: {0}",
  "群組「{0}」（{1} 個元件）": "Group “{0}” ({1} elements)",
  "{0} 個元件：{1}": "{0} elements: {1}",
  "整頁：{0}": "Slide: {0}",
  "{0} 步": "Steps: {0}",
  "第 {0} 步": "Step {0}",
  "第 {0}/{1} 步": "Step {0}/{1}",
  "{0} 個整頁 prompt": "Slide prompts: {0}",
  "群組（{0} 個元件）": "Group ({0} elements)",
  "新增 {0}": "Added: {0}",
  "刪除 {0}": "Removed: {0}",
  "改 {0} 個場景": "Scenes edited: {0}",
  "{0} 處：{1}": "Changes ({0}): {1}",
  "{0} 個停點": "Stops: {0}",
  "{0}：從第 {1} 步換頁": "{0}: new slide at step {1}",
  "基於 {0}": "Based on {0}",
  "{0} 個元件修改 · {1} 個 prompt": "Element edits: {0} · Prompts: {1}",
  "pptx：{0} 頁 · {1} 頁有備註 · {2} 次點擊 · {3} 段影片": "PPTX · Slides: {0} · With notes: {1} · Clicks: {2} · Videos: {3}",
  "{0} 個元件修改已併入原始檔或找不到元件，不再套用": "Skipped edits: {0}. Already applied or target missing.",
  "載入 {0} 會用那一版的設定取代目前的修改，確定嗎？": "Load {0} and replace the current edits?",
  "已載入 {0}": "Loaded {0}",
  "無法執行：{0}": "Cannot run: {0}",
  "已送出 {0}，agent 會接手": "Submitted {0} to the agent.",
  "已送出 {0}。agent 目前沒在等待：到終端機請它繼續": "Submitted {0}. Ask the agent in your terminal to resume.",
  "{0} 草稿已載入，待播放驗證": "Draft {0} loaded. Check playback before presenting.",
  "{0} 失敗：{1}": "{0} failed: {1}",
  "{0} 個場景": "Scenes: {0}",
  "（原本 {0}）": " (was {0})",
  " · {0} 處修改": " · Changes: {0}",
  "{0} 項": "Items: {0}",
  "讀自 {0}；執行後每個版本記在自己的 studio-outline.json。": "Loaded from {0}. Each run saves its own studio-outline.json.",
  "複製自 {0}": "Copy of {0}",
  "{0}（複本）": "{0} (copy)",
  "「{0}」執行後會移除；按「復原」可以拿回來": "“{0}” will be removed on Run. Choose Restore to keep it."
};

let language = "zh-Hant";
const preference = "edit-studio-language";

export function tr(source, ...values) {
  const message = language === "en" ? english[source] ?? source : source;
  return values.length ? message.replace(/\{(\d+)\}/g, (_, i) => values[i]) : message;
}

export function setupLanguage(refresh) {
  const picker = document.getElementById("language");
  const saved = localStorage.getItem(preference);
  picker.value = saved === "zh-Hant" || saved === "en"
    ? saved : /^zh\b/i.test(navigator.language) ? "zh-Hant" : "en";

  // Bind only the initial shell, before any project content or icons are inserted.
  const bindings = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const original = node.data, key = original.trim();
    if (Object.hasOwn(english, key)) bindings.push(() => {
      node.data = original.replace(key, () => tr(key));
    });
  }
  for (const attr of ["title", "aria-label", "placeholder"]) {
    for (const el of document.querySelectorAll("[" + attr + "]")) {
      const key = el.getAttribute(attr);
      if (Object.hasOwn(english, key)) bindings.push(() => el.setAttribute(attr, tr(key)));
    }
  }
  function apply() {
    language = picker.value;
    document.documentElement.lang = language;
    bindings.forEach(update => update());
  }
  apply();
  picker.onchange = () => {
    localStorage.setItem(preference, picker.value);
    apply();
    refresh();
  };
}

// Server diagnostics and free-form progress reports stay in their original language.
const progress = new Map([
  ["comparing playback frames", "正在比對播放畫面"],
  ["waiting for the agent", "等待 agent 接手"],
  ["copying the base version", "正在複製基礎版本"],
  ["preparing prompts", "正在準備 prompt"],
  ["building", "正在建立新版本"],
  ["checking the outline against the project", "正在核對大綱"],
  ["checking the layout edits against the project", "正在核對版面修改"],
  ["applying layout, stops and notes", "正在套用版面、停點與備註"],
  ["rendering the video (takes a while)", "正在輸出影片（需要一些時間）"],
  ["building deck.pptx with the project's pptx command (takes a while)", "正在使用專案指令產生 deck.pptx（需要一些時間）"],
  ["research-talk: checking dependencies", "正在檢查 Research Talk 相依套件"],
  ["research-talk: extracting scenes (takes a while)", "正在擷取場景（需要一些時間）"],
  ["research-talk: building deck.pptx", "正在產生 deck.pptx"],
  ["research-talk: checking the deck", "正在檢查投影片"],
  ["checking draft structure and timeline", "正在檢查草稿結構與時間軸"],
  ["applying the outline", "正在套用大綱"],
]);

export function stepLabel(step) {
  if (language === "en") return step === "草稿已建立，待播放驗證" ? tr(step) : step;
  const match = /^applying (\d+) prompt\(s\)( \+ the outline)?$/.exec(step);
  if (match) return `正在套用 ${match[1]} 個 prompt${match[2] ? " 與大綱" : ""}`;
  return progress.get(step) ?? step;
}
