# brag + /brag-pptx

This repo is [latent-spaces/brag](https://github.com/latent-spaces/brag) (the `/brag` and `/brag-slim` launch-video skills, MIT) plus two skills of our own:

- **`/brag-pptx`** — turn a /brag video or Hyperframes slide deck into a native, editable PowerPoint with click-by-click animations. No embedded video. Use it when the venue can't run `index.html`, or when you need a deck people can edit afterwards.
- **`/brag-studio`** — a local web editor for a /brag video: scrub the timeline, jump between click stops, drag / resize / hide elements, turn animations off, edit page splits and speaker notes, or right-click an element and leave a prompt. Press 執行 and the agent in your terminal applies it and renders a new version of both the video and the pptx.

## What /brag-pptx produces

- **Native shapes** — text, cards, boxes, table cells and bars become real PowerPoint text boxes and rectangles you can edit.
- **Transparent images** — equations (KaTeX), plots, `<svg>` wiring and anything else that can't be a shape.
- **Click animations** — every animation step of the source becomes one click (fade / wipe / letter-by-letter typing / motion path), with the original timing and delays.
- **Speaker notes and audio** — narration lines or captions become notes; root-timeline audio clips can be embedded and played on their click.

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

## Use /brag-studio

```text
/brag-studio open brag-output/composition in the editor
```

The agent starts a local server and opens `http://127.0.0.1:4810/`, then waits in the terminal.

```
┌──────────────────────────────────────────┬──────────────┐
│                                          │ 元件 x/y/w/h  │
│      the scene at the playhead (live)    │ 隱藏 · 關閉動畫 │
│   click / drag / resize · right-click    ├──────────────┤
│                                          │ speaker notes │
├──────────────────────────────────────────┤ changes       │
│ ◀ 上一步  ▶  下一步 ▶   0:07.4 / 0:20.0     │ 執行 ▶         │
│ | hook | goals |  demo  | outro |  scenes │ v003 ✓ ▶ ⬇    │
│ ├──①────②──③─────│──■④────⑤──┤ this one │ v002 ✓ ▶ ⬇    │
└──────────────────────────────────────────┴──────────────┘
```

- **Timeline** — a row of scenes for the whole video, and below it the current scene with its numbered click stops. Click a stop to jump to it, ← / → for the previous / next stop, Shift+← / → for scenes. Drag stops, add them, or mark one as the start of a new PowerPoint page.
- **Stage** — select, move and resize elements; Shift+click to select several and group them (⌘G), so one click picks the whole group. Right-click for 關閉動畫 (freeze the element as it looks now), 隱藏, or **輸入 prompt…** to ask for anything else ("slide in from the left instead", "drop the typing effect").
- **結束 studio** — stops the server and the waiting agent. Closing the tab also tells the agent, which stops waiting and asks whether to continue or end.
- **執行 / Run** — the page queues the draft; the agent in the terminal (any agent that runs shell commands: Claude Code, Codex, opencode, pi, Antigravity) copies the base version, applies the prompts to the HTML / GSAP, then `build.mjs` bakes the layout edits and renders `brag.mp4` + `deck.pptx`. Progress shows on the page, and the new version loads when it's done.
- **Versions** — every run is its own folder (`brag-studio/v001/`, `v002/`, …) with its source, edits, video and pptx. Nothing is overwritten; load any version to keep editing from there.

How it works and its limits: [`skills/brag-studio/SKILL.md`](skills/brag-studio/SKILL.md). Needs everything brag-pptx needs, plus FFmpeg for the video.

## /brag and /brag-slim

Unchanged from upstream: `/brag` turns the project you built into a short launch video with music, motion and share copy, rendered with [Hyperframes](https://hyperframes.heygen.com/); `/brag-slim` is the single-file version for Opus 5.5, Sonnet 5.5 and Fable 5.2. Requirements: Node.js 22+, FFmpeg on `PATH`, `npx hyperframes`.

For their full documentation see the [upstream README](https://github.com/latent-spaces/brag#readme) and [`skills/brag/SKILL.md`](skills/brag/SKILL.md).

## What's in this repo

- `skills/brag-pptx/` — **/brag-pptx** (ours)
- `skills/brag-studio/` — **/brag-studio** (ours): `scripts/` (server, wait / status / build) and `ui/` (the editor page)
- `skills/brag/`, `skills/brag-slim/` — upstream skills
- `.claude/skills/`, `.agents/skills/`, `.opencode/skills/` — symlinks to `skills/*` for agent discovery
- `.claude-plugin/`, `.codex-plugin/`, `plugin.json` — plugin manifests (upstream)
- `examples/`, `docs/` — upstream benchmark sites and launch site

## Syncing with upstream

```bash
git remote add upstream git@github.com:latent-spaces/brag.git   # once
git fetch upstream && git merge upstream/main
```

## Credits

- `/brag` and `/brag-slim` — [Shunit Haviv Hakimi / latent-spaces](https://github.com/latent-spaces/brag), MIT (see `LICENSE`)
- Music — [ende.app](https://ende.app/en) "Happy Beats / Business Moves" (CC BY 4.0); sound effects — [Kenney](https://kenney.nl/)
- Video generation — [Hyperframes](https://hyperframes.heygen.com/)
