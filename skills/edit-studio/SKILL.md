---
name: edit-studio
description: Edit an existing Research Talk or Hyperframes presentation, including text, callout boxes, slides, narration, animation stops, rehearsal timing and verification. Use for 開啟編輯器, 修改簡報, 拖曳, 調整導讀 or a follow-up change to a research talk.
---

# Edit Studio

Use the current project or the most recent unambiguous version. Preserve original files. For a direct chat change, edit a new version and rebuild without requiring the user to open the UI. For an interactive session follow [session instructions](references/session.md) and report the local URL. Install research-talk beside this skill for conversion and validation. Use explicit --runs when resuming an older project or keeping multiple talks in the same directory.

- For an external PPTX or PDF, identify what can be extracted. The editor requires Hyperframes source. Recover the original project or rebuild a new version with explicit disclosure of lost native animation information.
- Use the language menu in the top bar to switch between 繁體中文 and English. The UI initially follows the browser language and remembers a selection for this browser origin. Keep the talk, notes and user prompts in their original language unless asked to translate them.
- Preview 投影片, 影片 and 比對 at the same time in the existing tab. The movie is from the selected base version, while the stage includes draft edits. With no movie, the stage remains available. This comparison helps editing and cannot certify native playback.
- Use **Verify / 驗證** for saved exports. This runs the paired verifier on the selected version. Review `out/verify/results.json` after each paired build. For a repair request, inspect the base report, fix the underlying cause in the new version and compare again. Report remaining differences or missing players explicitly.
- Drag or resize text and focus boxes. Double-click plain text to edit it in the inspector. Use the border color picker for boxes. Change rich text, the background or a single part of a moving object's trajectory through scoped source edits. Respect locked layers. A focus box belongs to the presentation while selection handles belong only to the UI.
- On a request like “導讀太長”, trim repetitive context or secondary results. Preserve necessary prerequisites, key evidence and user-pinned sections. For “講慢一點”, add a worked example or reading pause where needed. Recalculate timing, notes, narration and subtitles with research-talk/scripts/plan.py. Keep a stated venue limit, otherwise let the revised content determine duration. Do not ask the user to pick a duration for a walkthrough.
- Build new versions as drafts. Follow the sibling research-talk/references/release.md before delivery. Verify changes in context, including adjacent transitions. Return the exact draft or release path, status and remaining checks.
