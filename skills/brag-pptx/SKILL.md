---
name: brag-pptx
description: Turn a /brag (Hyperframes) video or slide deck into a native, editable PowerPoint (.pptx) with click-by-click PowerPoint animations — no embedded video. Text, cards, boxes, table cells and bars become real PowerPoint shapes; equations, plots and wiring become transparent images; every animation step becomes a click (fade / wipe / exit) with the original timing. Use when someone says "/brag-pptx", "turn the brag video into PowerPoint", "make a PPT from the Hyperframes deck", "I need a pptx with animations, not video", or the venue can't run index.html.
---

# /brag-pptx

Hyperframes project → native PowerPoint with click animations. Four scripts in `<skill-dir>/scripts/`:

| script | does |
|---|---|
| `setup.sh` | installs puppeteer-core + headless Chrome (reuses Hyperframes' cached Chrome) and python-pptx / lxml / Pillow; idempotent |
| `extract.mjs` | loads each scene standalone in Chrome, splits it into units, samples the GSAP timeline at every click stop and every 0.1 s, screenshots image units → `extract.json` + PNGs |
| `build_pptx.py` | builds the .pptx (shapes + animation XML + audio + notes); `--debug-static` also writes one static slide per click state |
| `check.py` | validates the animation XML, flags values caught mid-animation, renders contact sheets of the debug deck through LibreOffice |

## What the input must be

A Hyperframes project directory: `index.html` whose scenes are hosts with `data-composition-id` / `data-composition-src` / `data-start` / `data-duration`, each scene a `<template>` file that registers a paused GSAP timeline as `window.__timelines["<id>"]` (the /brag output layout). Two modes, picked automatically:

- **manifest mode** — `index.html` carries a slideshow manifest (`<script type="application/hyperframes-slideshow+json">{"version":1,"slides":[{"sceneId","startTime","endTime","fragments":[abs times]}]}</script>`). Each fragment is one click; this is the faithful path when a slides version of the deck exists.
- **auto mode** — no manifest (a plain /brag video). Every moment where a scene holds still for ≥ `autoStops.minHold` s (default 0.8) becomes a click stop; the captions composition (id `captions`) supplies speaker notes; the voiceover is not embedded. Check the stops it found (printed per scene) — merge or drop pages with `splits` if a scene splits oddly.

Prefer manifest mode when the project has (or can cheaply get) a slides build: animations that run past a stop get captured half-way.

## Workflow

1. `bash <skill-dir>/scripts/setup.sh`
2. Find the project dir (the folder with `index.html` + `compositions/`). If there are both a video and a slides build, use the slides one.
3. Write a config only if needed (all keys optional; the `//` comments below are explanations — real JSON has none), e.g. `<project>/../pptx.config.json`:
   ```json
   {
     "splits":   { "hook": [1], "outro": [5] },            // new PPT page starts at these stop indices; 1-stop pages are static (title / thank-you)
     "animateSingle": true,                                  // 1-stop pages keep their entrance (plays on entry) instead of being a still; use for a plain /brag video, where every scene is one build + hold
     "chrome":   false,                                      // turn off root chrome (header / logo / rule in index.html outside every scene, see below)
     "wipe":     { "left": [".bar"], "up": [".col"] },      // CSS selectors entering with a wipe instead of a fade (bars that "grow": wipe.left)
     "type":     [".tl.cmd"], "typeSpeed": 45,               // text boxes that appear letter by letter (PowerPoint "Appear, by letter"), chars/s; first appearance only
     "dimContainers": [".body-wrap"],                        // containers that fade back behind a takeaway → one translucent backdrop instead of re-drawing everything
     "audio":    ["demo-noisy", "demo-enhanced"],            // root-timeline <audio> ids to embed ("all" | [] ); manifest default = all, auto default = none
     "playheads": { "demo-noisy": { "x": 378, "y": 172, "h": 296, "dx": 1420, "color": "#C8412F" } },  // only if the scene has no playhead element of its own: a bar that sweeps dx px while that clip plays
     "notes":    "../src/narration.json",                    // brag narration.json ({scenes:[{id,open?,items:[{say}|{clip},f?]}]}) or {sceneId:[note per stop]}; relative to the project dir
     "fonts":    { "outfit": "Calibri", "lato": "Calibri", "ibm plex mono": "Consolas" },  // CSS family → PowerPoint font; defaults: Calibri, mono → Consolas
     "skip":     ["captions"], "background": "#F7F5F0", "autoStops": { "minHold": 0.8 }
   }
   ```
   Use fonts that exist on the presenting machine (Calibri / Consolas ship with Office); web fonts would silently fall back.
4. Extract and build:
   ```bash
   S=<skill-dir>/scripts
   node $S/extract.mjs --project <project> --out <work>/brag-pptx [--config pptx.config.json] [--only id1,id2]
   python3 $S/build_pptx.py --extract <work>/brag-pptx --out <deck>.pptx [--config pptx.config.json] --debug-static <work>/brag-pptx/debug.pptx
   python3 $S/check.py --extract <work>/brag-pptx --deck <deck>.pptx --debug <work>/brag-pptx/debug.pptx --sheets <work>/brag-pptx/sheets
   ```
5. **Look at the contact sheets** (`sheets/sheet*.png`, one tile per click state) next to Hyperframes snapshots of the same stops. Typical fixes:
   - a number/text caught mid-animation (check.py ⚠) → longer slot for that step or shorter tween, rebuild the slides project, re-extract;
   - text overflowing a card → it was wrapped narrower in the browser; shorten the copy or widen the element;
   - something that should be editable came out as an image → it lives inside an `<svg>`, a KaTeX block, or a text block mixed with an inline image; move the text into its own HTML element.
6. Report to the user: page count and clicks, what is native vs image, the font mapping, that the edit view shows every state stacked (use the Selection / Animation pane — shapes are named `text · …`, `rect · …`), and that playback was validated structurally and in LibreOffice but **not in PowerPoint itself** unless you actually ran it there. Ask them to click through once in PowerPoint.

## How the conversion behaves (so you can predict and fix output)

- Units: elements with background/border → rectangles (per-side borders → lines); text-only blocks → one text box with runs (colour, weight, italic, underline, strike, super/subscript, letter-spacing, `<br>`); `<img>` → picture (pixelated sources are upscaled nearest-neighbour); `<svg>` (inline or `<img src="*.svg">`), KaTeX, `clip-path`ed images, vertical/rotated text, text mixed with inline graphics → isolated transparent PNG.
- Text runs keep word gaps made by margins instead of spaces (inline-block word spans, measured from where the words render), and `white-space: pre` text keeps its line breaks and indentation.
- A unit's state = visibility, opacity level, rounded bbox, and content. Each distinct state is its own shape, shown inside the click where it happens, delayed as in the source (first effect of every click starts immediately). Dims (opacity < 1) become transparent shapes. A unit that changes in place (a colour, lines added to an svg) is swapped without dipping through half-transparency: a brighter-or-equal new state fades in on top and the old one vanishes once covered; a dimmer new state is just there underneath while the old one fades out.
- Entrances are read off the source tween: a unit wiped open by an ancestor's `clip-path: inset(…)` wipes in from that side; one growing from an edge (`scaleX`/`scaleY` 0→1, e.g. bars) wipes in from the fixed edge; one scaling in around its centre by more than 20 % (`scale: 2.2 → 1`, `0.5 → 1`) gets PowerPoint's Zoom from that factor; durations follow the source. Everything else fades. `wipe` / `type` selectors in the config override this.
- An image unit (svg) can be "visible" before it shows anything — paths drawn in with `stroke-dashoffset`. Each image state is screenshotted; states that render blank are dropped, and an entrance waits for the first moment something is drawn (anti-aliasing specks do not count).
- Root chrome: elements of `index.html` outside every scene host (a running header, a logo, a rule) go on every page unanimated, above or below the scene by z-index (DOM order on a tie). The root timeline is seeked to each scene's last stop, so chrome the video hides during a scene (a logo faded out on the title card) is left off that scene's pages. A full-stage rectangle in the background colour (the page ground) is skipped.
- Pure translations (same size, moved ≥ `motion.minPx`, default 20 px) become straight PowerPoint motion paths at the original time — including elements that appear, sweep and leave inside one step (scan highlights, playheads). The shape sits where the move starts in the edit view. Moves that coincide with a counting number are treated as layout reflow and skipped; `"motion": {"off": true}` disables all of it.
- Scale changes after the entrance (pulses), counters and drawing-on strokes are reproduced as end states, not tweens; blur is dropped (a blur-in is a fade). Entrances matching `type` selectors are typed out letter by letter (only the unit's first state — a later state of the same line, e.g. moved or dimmed, fades).
- Units are collected once, at the last stop of the scene, and then followed by element identity. Consequences: an element that is `display:none` at that moment is never converted (hide come-and-go things with `opacity:0` instead), and an element replaced through `innerHTML` is a different node, so the unit stops changing (update text/attributes in place). An `<img>` whose `src` changes counts as a new state.
- Every sampled difference is a separate shape. A tween that runs across the 0.1 s sampling grid (typing, a growing bar, a counting number, a line being drawn) becomes dozens of stacked shapes or is caught half-way; let the source jump to the end value and let PowerPoint supply the motion (`type`, `wipe`, the default fade).
- The first stop of each page plays automatically on entry (like `hyperframes present`); later stops are clicks.
- Root-timeline audio is embedded as an off-slide audio object and played with `playFrom(0)` at its offset inside the step.

## Input that is not a Hyperframes project (e.g. a /brag-slim stage)

/brag-slim draws the whole video from one page with a `renderFrame(t)`-style function instead of GSAP compositions. Wrap it instead of rebuilding it:

1. One `compositions/<scene>.html` per scene: the stage's CSS + markup with `data-composition-id="<scene>"` on the stage root, the stage script reduced to that one scene, and a fake timeline `window.__timelines["<scene>"] = { seek(t) { renderFrame(t); return this; }, duration() { return D; }, time() { return 0; }, pause() { return this; } }`. `index.html` gets one host div per scene plus a manifest whose `fragments` are the click stops.
2. If the page builds itself asynchronously (fetches data, waits for fonts or iframes), set `window.__pptxReady` to a promise that resolves after the timeline is registered; `extract.mjs` waits for it.
3. In the wrapped copy (not the video), make every tween jump to its end value (an `ease` that returns 0/1, no scene fades, counters showing the final number, charts drawn whole), render each terminal line as its own block created once and shown with `opacity`, and mark command lines for `type` and bars for `wipe.left`. A bar with padding is still a few px wide at width 0 — give it `opacity:0` until it has a width.
4. Put each stop where its step has settled (e.g. just before the next narration line starts) and one narration line per stop in `notes` (`{sceneId: [note per stop]}`).
5. iframes are not converted: render one screenshot per stop and stack them as `<img>`s in the composition, showing the stop's image with `opacity` (not `display`).

## Limits

- Not tested against Keynote / Google Slides — PowerPoint (Windows/Mac) is the target.
- Text is re-flowed by PowerPoint with the mapped font; long lines may wrap differently than in the browser.
- Elements outside the 1920×1080 stage, `<video>`, canvas animations and 3D transforms are not converted (canvas becomes a still).
