# brag + /brag-pptx

This repo is [latent-spaces/brag](https://github.com/latent-spaces/brag) (the `/brag` and `/brag-slim` launch-video skills, MIT) plus one skill of our own:

**`/brag-pptx` — turn a /brag video or Hyperframes slide deck into a native, editable PowerPoint with click-by-click animations. No embedded video.**

Use it when the venue can't run `index.html`, or when you need a deck people can edit afterwards.

## What /brag-pptx produces

- **Native shapes** — text, cards, boxes, table cells and bars become real PowerPoint text boxes and rectangles you can edit.
- **Transparent images** — equations (KaTeX), plots, `<svg>` wiring and anything else that can't be a shape.
- **Click animations** — every animation step of the source becomes one click (fade / wipe / letter-by-letter typing / motion path), with the original timing and delays.
- **Speaker notes and audio** — narration lines or captions become notes; root-timeline audio clips can be embedded and played on their click.

## Install

The repo is private, so you need GitHub access to it (SSH key or `gh auth login`).

**Claude Code plugin** (installs `/brag`, `/brag-slim` and `/brag-pptx`):

```bash
/plugin marketplace add shangfuu/brag
/plugin install brag@brag
```

**Just /brag-pptx, copied by hand:**

```bash
rsync -a --exclude '.DS_Store' skills/brag-pptx/ ~/.claude/skills/brag-pptx/
```

Restart Claude Code after copying. Like the other skills, `skills/brag-pptx/` is also symlinked into `.claude/skills/`, `.agents/skills/` and `.opencode/skills/` for agents that discover skills from the project root.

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
