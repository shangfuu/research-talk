# brag + /brag-pptx + /brag-studio

This repo is [latent-spaces/brag](https://github.com/latent-spaces/brag) (the `/brag` and `/brag-slim` launch-video skills, MIT) plus two skills of our own:

- **`/brag-studio`** — a local web editor for a /brag video. Scrub the timeline, jump between click stops, drag / resize / hide / group elements, turn animations off, edit page splits and speaker notes, or right-click an element and leave a prompt. Press 執行 and the agent in your terminal applies it and renders a new version of both the video and the pptx.
- **`/brag-pptx`** — turn a /brag video or Hyperframes slide deck into a native, editable PowerPoint with click-by-click animations. No embedded video. Use it when the venue can't run `index.html`, or when you need a deck people can edit afterwards.

![brag-studio: the scene at the playhead, a selected group, a pending prompt, speaker notes per step and the two-level timeline](docs/assets/brag-studio/editor.png)

## Install

The repo is private, so you need GitHub access to it (SSH key or `gh auth login`).

**Claude Code plugin** (installs `/brag`, `/brag-slim`, `/brag-pptx` and `/brag-studio`):

```bash
/plugin marketplace add shangfuu/brag
/plugin install brag@brag
```

**Just our skills, copied by hand** (brag-studio needs brag-pptx next to it):

```bash
rsync -a --exclude '.DS_Store' skills/brag-pptx/ ~/.claude/skills/brag-pptx/
rsync -a --exclude '.DS_Store' skills/brag-studio/ ~/.claude/skills/brag-studio/
```

Use your agent's skills folder instead of `~/.claude/skills/` for Codex, opencode and others (e.g. `~/.agents/skills/`). Restart the agent after copying. Like the other skills, both are also symlinked into `.claude/skills/`, `.agents/skills/` and `.opencode/skills/` for agents that discover skills from the project root.

## /brag-studio walkthrough

The screenshots below use the `swiss-grid` example that `npx hyperframes init` creates.

### 1. Open the editor

Point it at a Hyperframes project (for a /brag run that is `<output-dir>/composition/`):

```text
/brag-studio open brag-output/composition in the editor
```

The agent starts a local server, opens `http://127.0.0.1:4810/` in your browser, and then waits in the terminal for you to press 執行. The badge at the top right shows whether an agent is waiting.

### 2. Find the moment you want to change

- The **top row** of the timeline is the whole video, one block per scene. Click a scene to go there.
- The **bottom track** is the current scene. Its numbered dots are the click stops (one click each in the pptx). Click a dot to jump to it, or use ← / → (stops), Shift+← / → (scenes) and space (play).
- Drag a dot to move a stop, add one with **＋ 停點**, or right-click a dot to delete it or make it **start a new PowerPoint page** (the orange square ③ in the screenshot above).
- The **speaker notes** panel has one box per step; the current step is highlighted.

### 3. Edit the layout

- Click an element to select it. Drag it to move it, drag the corner to resize it, or type exact numbers in the panel.
- **Drag on empty space** to draw a box: every element fully inside it is selected (⌘-drag starts the box on top of an element). **Shift+click** or Shift+box adds more. **建立群組** (⌘G) saves them as a named group: one click then selects the whole group, and a double-click selects a single member.
- These edits apply to the element for the whole scene: its animation still plays, just from the new position.

### 4. Turn an effect off, or ask for a different one

Right-click an element (or a group):

<img src="docs/assets/brag-studio/context-menu.png" alt="right-click menu: 關閉動畫, 隱藏, 輸入 prompt, 解散群組, 重設" width="420">

- **關閉動畫** keeps the element exactly as it looks at this moment, with no animation.
- **隱藏** hides it.
- **輸入 prompt…** describes any other change in words. The agent will make it in the HTML / GSAP:

![the prompt dialog on the 3 OF 4 headline: "Count 3 OF 4 up from 0 OF 4 instead of fading it in"](docs/assets/brag-studio/prompt.png)

Pending prompts are outlined in purple on the stage (`P1 待處理`). Everything you changed is listed under **這一版的修改**, where you can jump to it or remove it.

### 5. Press 執行

The page queues the draft as a new version. The agent in the terminal picks it up and gets a short brief for each prompt, with a screenshot that outlines the element in red:

```text
RUN v002 · base v001 · video yes · pptx yes
note from the user: count-up for 3 OF 4
project copy for this version: brag-studio/v002/project

PROMPTS (1) — change the composition source so each one is done:

1. scene "graphics" · file brag-studio/v002/project/compositions/graphics.html
   element: div.stat-value 「3 OF 4」
   selector: [data-composition-id="graphics"]:not(:has([data-composition-id="graphics"])) #stat3 > div:nth-of-type(1)
   time: 9.50 s in the video (9.50 s into the scene)
   screenshot (outlined in red): brag-studio/v002/shots/p1.png
   request: Count "3 OF 4" up from 0 OF 4 instead of fading it in
```

The agent edits only that version's copy of the project, reports each step, and runs `build.mjs`. That script applies your layout edits, stops and notes, then renders `brag.mp4` and builds `deck.pptx`. You can follow along in the page:

![v002 being processed: the banner and the version list show the agent's progress, v001 is done with its video and pptx](docs/assets/brag-studio/running.png)

This works with any agent that can run shell commands: Claude Code, Codex, opencode, pi or Antigravity.

### 6. Check the new version, keep going

When the build finishes, the editor switches to the new version. Each version shows its video (▶ 影片) and its pptx (⬇ pptx):

![the finished v002 video, with 3 OF 4 counted up, played inside the editor](docs/assets/brag-studio/versions.png)

Every run gets its own folder (`brag-studio/v001/`, `v002/`, …) with its source, edits, video and pptx. Nothing is overwritten, and **載入此版繼續編輯** takes you back to any version.

### 7. Stop

Press **結束 studio** (top right). The server stops and the agent stops waiting. If you just close the tab, the agent notices within about 15 seconds, stops waiting, and asks you in the terminal whether to continue (it reopens the page) or end. All versions stay in the runs folder, and starting `/brag-studio` again continues from there.

How it works and its limits: [`skills/brag-studio/SKILL.md`](skills/brag-studio/SKILL.md). It needs everything brag-pptx needs, plus FFmpeg for the video.

## What /brag-pptx produces

- **Native shapes** — text, cards, boxes, table cells and bars become real PowerPoint text boxes and rectangles you can edit.
- **Transparent images** — equations (KaTeX), plots, `<svg>` wiring and anything else that can't be a shape.
- **Click animations** — every animation step of the source becomes one click (fade / wipe / letter-by-letter typing / motion path), with the original timing and delays.
- **Speaker notes and audio** — narration lines or captions become notes; root-timeline audio clips can be embedded and played on their click.

## Use /brag-pptx

Point it at a Hyperframes project (the folder with `index.html` + `compositions/`, as `/brag` writes it):

```text
/brag-pptx turn brag-output/ into a PowerPoint
```

It picks one of two modes:

- **manifest mode** — `index.html` carries a Hyperframes slideshow manifest; each fragment becomes one click. Most faithful; use it when a slides build of the deck exists.
- **auto mode** — a plain /brag video. Every moment a scene holds still for ≥ 0.8 s becomes a click; captions become speaker notes.

`/brag-slim` output (one page with a `renderFrame(t)` function) works too: the skill wraps the stage into per-scene compositions first. See [`skills/brag-pptx/SKILL.md`](skills/brag-pptx/SKILL.md).

Under the hood there are four scripts in `skills/brag-pptx/scripts/`:

| script | does |
|---|---|
| `setup.sh` | installs puppeteer-core + headless Chrome (reuses Hyperframes' Chrome) and python-pptx / lxml / Pillow into `~/.cache/brag-pptx`; idempotent |
| `extract.mjs` | loads each scene in Chrome, splits it into units, samples the GSAP timeline at every click stop and every 0.1 s, screenshots image units |
| `build_pptx.py` | builds the .pptx (shapes + animation XML + audio + notes); `--debug-static` writes one static slide per click state |
| `check.py` | validates the animation XML, flags values caught mid-animation, renders contact sheets of the debug deck via LibreOffice |

Optional `pptx.config.json` tunes page splits, wipe/typing selectors, font mapping, audio and notes — the keys are documented in `SKILL.md`.

### Requirements

- Node.js 22+ and Python 3
- LibreOffice (for `check.py` contact sheets)
- Fonts that exist on the presenting machine (defaults: Calibri, mono → Consolas)

### Limits

- Target is PowerPoint (Windows/Mac); Keynote and Google Slides are untested. Click through the deck once in PowerPoint before presenting.
- Scale, counters and drawing-on strokes appear as end states, not tweens.
- `<video>`, canvas animations, 3D transforms and anything outside the 1920×1080 stage are not converted.

## /brag and /brag-slim

Unchanged from upstream: `/brag` turns the project you built into a short launch video with music, motion and share copy, rendered with [Hyperframes](https://hyperframes.heygen.com/); `/brag-slim` is the single-file version for Opus 5.5, Sonnet 5.5 and Fable 5.2. Requirements: Node.js 22+, FFmpeg on `PATH`, `npx hyperframes`.

For their full documentation see the [upstream README](https://github.com/latent-spaces/brag#readme) and [`skills/brag/SKILL.md`](skills/brag/SKILL.md).

## What's in this repo

- `skills/brag-pptx/` — **/brag-pptx** (ours)
- `skills/brag-studio/` — **/brag-studio** (ours): `scripts/` (server, wait / status / drop-edit / build) and `ui/` (the editor page)
- `skills/brag/`, `skills/brag-slim/` — upstream skills
- `.claude/skills/`, `.agents/skills/`, `.opencode/skills/` — symlinks to `skills/*` for agent discovery
- `.claude-plugin/`, `.codex-plugin/`, `plugin.json` — plugin manifests (upstream)
- `examples/`, `docs/` — upstream benchmark sites and launch site
- `docs/assets/brag-studio/` — the brag-studio screenshots in this README

## Syncing with upstream

```bash
git remote add upstream git@github.com:latent-spaces/brag.git   # once
git fetch upstream && git merge upstream/main
```

## Credits

- `/brag` and `/brag-slim` — [Shunit Haviv Hakimi / latent-spaces](https://github.com/latent-spaces/brag), MIT (see `LICENSE`)
- Music — [ende.app](https://ende.app/en) "Happy Beats / Business Moves" (CC BY 4.0); sound effects — [Kenney](https://kenney.nl/)
- Video generation — [Hyperframes](https://hyperframes.heygen.com/)
