---
name: brag-studio
description: Open a local web editor for a /brag (Hyperframes) video so the user can edit the story outline (overall story, each scene's title / on-screen content / narration / length, add / remove / reorder scenes), scrub the timeline, jump between click stops, drag / resize / hide / group elements, turn an element's animation off, edit page splits and speaker notes, and right-click an element to leave a prompt ("make this slide in from the left"). Pressing 執行 / Run in the page hands the run back to you in the terminal: you apply the prompts to a copy of the project, then one script bakes the edits and renders a new versioned video + PowerPoint (via brag-pptx). Every run is a new version; nothing is overwritten. Use when someone says "/brag-studio", "edit the brag video", "let me adjust the layout / slides in a browser", or wants to tweak a /brag video or its pptx without describing every change in chat.
---

# /brag-studio

A local editor on top of a Hyperframes project. The page never edits files: the user edits a draft there, presses 執行 / Run, and **you** (the agent in the terminal) pick the run up, apply the prompts, and build. This works the same in any agent that can run shell commands (Claude Code, Codex, opencode, pi, Antigravity, …) — it only uses commands and their printed output.

Scripts in `<skill-dir>/scripts/`:

| script | does |
|---|---|
| `serve.mjs` | the editor page + API on `http://127.0.0.1:4810/`; first start copies the project to `<runs>/v000/` |
| `wait.mjs` | blocks until the user presses Run (or ~8 min pass, or the user ends / closes the editor), claims the run, copies its base version, screenshots each prompt's element, prints the job |
| `status.mjs` | reports progress (`--step`), success (`--done`) or failure (`--fail`) to the page |
| `drop-edit.mjs` | retires layout edits of a run (`--list` shows them) so they are not applied again, now or in later versions |
| `build.mjs` | drops layout edits that match nothing, bakes the edits into a copy, builds `out/deck.pptx` (brag-pptx + `check.py`, or `--pptx-cmd`) and renders `out/brag.mp4`, reporting each step and what the deck contains |

## Input

A Hyperframes project folder: `index.html` with scene hosts (`data-composition-id` / `data-composition-src` / `data-start` / `data-duration`) and one `compositions/<scene>.html` per scene, each registering a paused GSAP timeline as `window.__timelines["<scene>"]`. For a /brag run that is `<output-dir>/composition/`. If the project has a brag-pptx config (`pptx.config.json`: fonts, wipe / type selectors, notes, splits), pass it with `--config`: its `notes` path is read relative to the project, as brag-pptx does, and stored absolute so the copies in the runs folder find it.

Splits and notes are counted per click stop, so they only line up when the studio has the same stops the config was written for. A project without a slideshow manifest gets one stop per scene; if its stops live elsewhere (a pptx copy of the project made by your own script, a stops JSON), pass them with `--stops`. If the project has its own pptx pipeline (clips cut from the video, font fixes, post-processing), pass it with `--pptx-cmd`; the plain brag-pptx deck is only a draft for such a project.

`/brag-slim` output is one page, not a Hyperframes project: wrap it first as described in the brag-pptx skill ("Input that is not a Hyperframes project"), and pass the command that renders the video with `--render-cmd` (see below).

## Requirements

Node.js 22+, Python 3, FFmpeg + ffprobe on `PATH` (for the video), and the **brag-pptx** skill installed next to this one (or `BRAG_PPTX=<its scripts dir>`). Headless Chrome and python-pptx come from brag-pptx's `setup.sh`, which `build.mjs` runs; run it once yourself before starting so the first preview screenshots work:

```bash
bash <brag-pptx-dir>/scripts/setup.sh
```

## Workflow

1. **Start the editor** so it keeps running after the command returns (use your agent's background-process feature, or `nohup … &`):
   ```bash
   nohup node <skill-dir>/scripts/serve.mjs --project <project> [--config <pptx.config.json>] [--stops <file>] [--render-cmd "…"] [--pptx-cmd "…"] > /tmp/brag-studio.log 2>&1 &
   ```
   It opens the browser and prints the URL and the **runs folder** (default `<project>/../brag-studio/`). Read the log to get both. Tell the user the URL and what they can do there (below). If the port is busy, it says so — an earlier studio is probably still running; reuse it or pass `--port`.

2. **Wait for the user** — run in the foreground:
   ```bash
   node <skill-dir>/scripts/wait.mjs --runs <runs>
   ```
   The first output line says what happened:
   - `WAITING …`: nothing yet; run the same command again. Keep doing this; do not ask the user anything in between.
   - `RUN vNNN …`: a run to handle — go to step 3. The rest of the output lists the project copy for this version, each prompt (scene, composition file, the element selector(s) — several for a group or multi-selection, to be treated together — time, screenshot with the element(s) outlined in red, the user's words), the outline changes if the user edited the outline (`OUTLINE …`), and the commands to run next.
   - `QUIT …`: the user pressed 結束 studio and the server has already stopped. Stop waiting; tell the user the studio is closed and where the versions are. Done.
   - `PAGE CLOSED …`: the user closed the editor tab. Stop waiting — do **not** loop again. Tell the user the page was closed, give the URL (the server is still running), and ask: continue (reopen the URL for them, then wait again) or end (stop the server).
   - `SERVER DOWN …`: the server is gone (killed or crashed). Stop waiting, tell the user, and offer to start it again (step 1 with the same `--runs`).
   - While you are waiting, the user cannot talk to you in the terminal without interrupting the command; that is expected. If they interrupt to chat, answer, then go back to waiting. The page shows whether an agent is waiting ("agent 等待中" / "agent 沒在等待"); a run queued while nobody waits stays queued until you run `wait.mjs` again.

3. **Apply the prompts** (skip if there are none):
   - Edit **only** files inside `<runs>/vNNN/project/`. Never touch `v000` or other versions, and never the user's original project.
   - Look at the screenshot, find the element in the composition (the selector is relative to the scene root), and change its markup / CSS / GSAP tweens so the request is done. Keep `window.__timelines["<scene>"]` registered and the scene's duration unchanged.
   - Do not apply layout, hide, "animation off", stops, page splits or notes yourself — they are in `request.json` and `build.mjs` applies them.
   - The job lists the `LAYOUT EDITS` already on the prompted scenes. They are CSS added on top of the source, and they carry on into every later version. When you fold one into the source (the user resized a box and asks you to refine it: write the new geometry into the markup), or your change removes or renames the element it points at, retire it, or it is applied twice now and comes back in the next version:
     `node <skill-dir>/scripts/drop-edit.mjs --runs <runs> --run vNNN "<scene>|<selector>" …` (`--list` shows the run's edits). Do this before `build.mjs`; the page drops them from the draft when the run is done. `build.mjs` drops edits whose selector matches nothing by itself and says so.
   - If a request is ambiguous, pick the most reasonable reading and say what you did in the status line.
   - After each prompt: `node <skill-dir>/scripts/status.mjs --runs <runs> --run vNNN --step "prompt 2/3 done: <what you changed>"`.

   **Outline changes** (the `OUTLINE` section; do them before the prompts, since they can add, remove or move scenes):
   - Text changes to a scene's title / 畫面內容 / 旁白 mean: change what that scene shows and says. 旁白 is narration or the speaker script; if the project has voiceover audio or captions, regenerate or adjust them the way the project made them, or say you could not.
   - New scenes: write `compositions/<new-id>.html` in the neighbouring scenes' style (a copy of the `from` scene when given), register `window.__timelines["<new-id>"]`, add its host to `index.html`, and write the id you chose into that entry's `"id"` in `vNNN/outline.json`.
   - Removed scenes: drop their hosts. Then lay the scenes out back to back in the wanted order with the wanted lengths: `data-start` / `data-duration`, the slideshow manifest if there is one, and anything timed to the whole video (music cues, narration, captions); stretch or trim a scene's timeline to its new length.
   - If the overall story changed, re-read the scenes and adjust their wording to tell it.
   - `build.mjs` refuses to build until every outline scene exists in the project, then saves the outline with the version (`project/studio-outline.json`) and moves the user's stops along with their scenes. Report with `status.mjs --step "outline done: …"`.

4. **Build**: `node <skill-dir>/scripts/build.mjs --runs <runs> --run vNNN`. It reports its own progress to the page. With the plain brag-pptx deck it runs brag-pptx's `check.py` and fails on a broken animation XML. If it fails, read the error (and the log it names), fix what is yours to fix (e.g. a composition you broke) and run it again; if you cannot, `status.mjs --fail "<why>"` — the page gives the prompts back to the user's draft.

5. **Check, report and loop**: `DONE` prints what the deck contains (slides, slides with notes, clicks, embedded movies, and whether it is the plain brag-pptx deck or the project's own pipeline); the page shows the same. Compare that with what the user's deck should have, and look at the video frames and the deck you changed (open the deck, or check its slides) before calling it done: never hand over a deck you have not looked at. Then tell the user in one or two lines what changed in vNNN (the page already shows the new version, its video and pptx), and go back to step 2.

6. **Stop** when the user presses 結束 studio (you get `QUIT`) or says they are done: stop the server process if it is still running (its pid is in `<runs>/server.json`; `kill` it, or use your agent's stop for the background task). The runs folder stays; starting `serve.mjs` again with the same `--runs` continues where it left off.

## What the user does in the page

- Two modes in the header: 畫面 (key 1, everything below) and 大綱 (key 2). 大綱 has a rail on the left listing every scene (number, title, length, a dot when changed; click to jump, drag to reorder) and, on the right, the story — a "這一版想怎麼改故事" note in the user's own words plus the plan's items (collapsed under 計畫內容) — then one card per scene: title, 畫面內容, 旁白 / 講稿, length (times update live). "在這裡插入場景" between cards, duplicate, delete (restorable until Run), and open a scene in 畫面. The direction note reaches you as `DIRECTION` and is the main instruction for that version; it is cleared once the version is built. The first outline comes from `brag-plan.md` (best effort: storyboard tables with a scene and a content column, `### Scene n — name` headings, `**scene-id**` narration bullets); after an outline run each version keeps its own `project/studio-outline.json`.
- Timeline, two rows: the top row is the whole video, one block per scene (click to go there); the bottom track is only the current scene, with its numbered click stops. Click a stop to jump there; ◀ / ▶ (← / →) previous / next stop, ⏮ / ⏭ (Shift+← / →) previous / next scene, space plays. Drag a stop to move it, "＋ 停點" adds one at the playhead, right-click a stop to delete it or start a new PowerPoint page there.
- Stage: click an element to select it, drag to move, drag the corner to resize; the panel takes exact numbers. Drag on empty space (or ⌘-drag from on top of an element) draws a selection box that selects every visible element fully inside it (layout-only wrappers are split into their parts); Shift+click / Shift+box adds / removes elements; "建立群組" (⌘G) saves the selection as a named group — clicking any member then selects the whole group (double-click or Alt+click selects one member). Right-click: 關閉動畫 (keep it as it looks at this moment, for the whole scene), 隱藏, 輸入 prompt…, 建立 / 解散群組, 選取上一層, 重設. Everything works on the whole selection. "整頁 prompt" (transport button, P, or the first right-click item) leaves a prompt for the whole scene instead of an element: it reaches you marked `WHOLE PAGE`, with a plain screenshot of that moment, and may change anything in the scene (layout, styling, content, motion).
- 結束 studio (top right) stops the server and tells the waiting agent to stop.
- Side panels: speaker notes per stop, a list of everything changed in this draft, and the runs: each version's state and progress, its video and pptx, and "載入此版繼續編輯" to go back to any version.

## How edits are applied (so you can predict the output)

- Layout edits are CSS appended to each composition in `vNNN/baked/`: `translate` (separate from `transform`, so the element's own animation still plays, shifted), `width` / `height` with `!important`; hide = `visibility: hidden; opacity: 0`; "animation off" forces the computed `opacity` / `transform` / `clip-path` of the moment the user picked. Each rule is scoped to its scene root, so it matches both in the full video and in a scene loaded alone (brag-pptx).
- An edit belongs to an element, not to a moment: moving an element shifts its whole animation, and a width / height edit pins its size for the whole scene, which stops a size animation (an SVG box morphing between regions, a bar growing). The panel warns when the selected element's own size or position is animated by the timeline and offers "改成 prompt", which turns the edit into a prompt for that moment (marked with the time) for you to do in the animation instead.
- `<video>` / `<audio>` with `data-start` are played by the Hyperframes runtime, not by the scene's timeline; the preview and the prompt screenshots place them the same way (`data-start`, `data-duration`, `data-media-start`, `data-playback-rate`; hidden outside their clip). The scene does not need code of its own for that.
- Groups are an editing aid: moving or hiding a group writes the same edit to each member, and a prompt on a group lists every member. In the video and the pptx the members stay separate elements.
- Stops become the slideshow manifest in `baked/index.html`; notes and page splits go into `vNNN/pptx.config.json` (`notes` → `baked/studio-notes.json`, `splits`).
- Versions: `vNNN/project/` is the source of that version (its base + the prompt changes, without the layout edits); `vNNN/request.json` holds the edits. Starting from a version means its project plus its edits, so edits carry forward and are never baked twice.

## Options

- `--render-cmd "<command>"` (serve.mjs): how to render the video instead of `npx hyperframes render`, run inside `vNNN/baked/` with `{project}` and `{out}` replaced by the baked folder and the target `.mp4`. Saved in `studio.json`.
- `--pptx-cmd "<command>"` (serve.mjs): the project's own deck build instead of brag-pptx, run inside `vNNN/baked/` with `{project}` (the baked folder), `{video}` (this version's `out/brag.mp4`), `{out}` (`out/deck.pptx`) and `{config}` (the version's pptx config with the edited notes and splits). When it uses `{video}`, the video is rendered first. Saved in `studio.json`; `--pptx-cmd ""` goes back to brag-pptx.
- `--stops <file>` (serve.mjs): click stops for a project without a slideshow manifest: an `index.html` that has one, the manifest JSON, or `{sceneId: [times in the video]}`. On the first start they become v000's manifest; on a later start they are added to the draft (the user sees them as changes).
- `--config`, `--render-cmd`, `--pptx-cmd` given again on a later start replace the saved ones.
- `--plan <brag-plan.md>` (serve.mjs): the plan the first outline is read from; by default `brag-plan.md` in or next to the project. Saved in `studio.json`.
- `--port <n>`, `--no-open`, `--runs <dir>`.
- `build.mjs --only pptx|video` rebuilds just one output.

## Limits

- The preview shows one scene at a time, like the pptx pages. Scenes that overlap in time (parallel tracks) are previewed separately; the master composition in `index.html` itself is not editable.
- An element is identified by a CSS path; if a prompt restructures a scene, earlier layout edits on that scene may no longer match. `build.mjs` drops the ones that match nothing (with headless Chrome) and reports them, but an edit that now matches a different element is not caught: when you change structure, check the run's edits (`drop-edit.mjs --list`) against the new markup, and say so.
- Text content is not edited in the page; use a prompt for that.
