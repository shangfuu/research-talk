# From narration to timed scenes

Keep versioned folders with project/, config.json, script.json, sources.json, work/ and out/. Store media locally inside project/. Use Node 22+, Python 3, FFmpeg and a working Hyperframes installation. Run scripts/setup.sh for the converter. Check available voices and use an authorized voice with correct scientific pronunciation. If narration cannot be generated, label silent previews explicitly.

Example script.json for one scene

```json
{"scenes":[{"id":"method","title":"Shared state","beats":[
  {"say":"First we write the shared state.","motion":0.7,"pause":0.8},
  {"say":"All four queries now read the same state.","pause":1.6}
]}]}
```

Run `python3 "$S/plan.py" script.json > timing.json` with S pointing to the skill's scripts directory. Omit limitSeconds for an unconstrained walkthrough. Initial speech estimates use 4 Han characters or 2.4 English words per second. Set voiceSeconds from measured narration audio for each beat, including equations, then rerun. motion and speech overlap, pause follows both. Include sequential motion in separate beats. Adjust pauses for dense figures. If overSeconds is positive, edit the script and repeat. Generate chapter marks and subtitles from the measured times. Keep an editable research-plan.md alongside the project.

Write project/index.html with local GSAP, the root timeline, audio tracks, and one host per scene using data-composition-id, data-composition-src, data-start and data-duration with double quotes. Embed timing.json's manifest object in a script of type application/hyperframes-slideshow+json. Fragments are absolute seconds at settled states. Each compositions/ID.html has a template containing a 1920×1080 scene root with matching data-composition-id, scoped CSS and a script registering a paused GSAP timeline in window.__timelines[ID] at local time zero. Keep the DOM stable across seeks. Give editable leaf text and boxes unique IDs. Mark content and focus frames with data-role="content" or "focus". Give background artwork and ornaments separate sibling layers with data-role="background" or "decoration". data-locked="true" locks descendants too. Keep moving focus frames aligned with their source image.

Set config.json, for example `{"mode":"guided","target":"PowerPoint","audio":[],"notes":"notes.json"}`. In project/notes.json map each ID to one string per stop. Keep voiceover in the movie. Decide whether separate demo audio is required.

- animated uses matching native clicks and video events. Only make stops for visible changes.
- guided uses video-only zoom and callouts. Log them in the source ledger, clear them and restore the complete page before the last stop. The converter uses the last stop of each scene as one static page and retains all notes.
- static holds one complete scene through its narration. No motion, transitions, timed changes or burned-in captions. Use separate subtitle files.

Render from project/ with `npx hyperframes render --output "$VERSION/out/talk.mp4"` using an absolute VERSION path. Inspect sampled frames, captions, audio levels, equations and chapter boundaries. For a long talk cache independent scene media and retime all downstream chapters, captions and stops after edits. Preserve a separate version per revision.

## Test a local checkout

From the repository root on the branch you want to test, run **one** of these pairs in a terminal. Use a separate test profile if you already have a marketplace named `research-talk`.

**Codex CLI**

```bash
codex plugin marketplace add "$PWD"
codex plugin add research-talk@research-talk
```

**Claude Code CLI**

```bash
claude plugin marketplace add "$PWD"
claude plugin install research-talk@research-talk
```

Run `python3 -m unittest discover -s tests` from the repository root to exercise timing and synthetic playback checks.

## Repairing a shifted label

If Verify shows text sitting at the bottom of a tall single-line callout in Impress, inspect the CSS line height and whitespace. When the author used the full box height for line spacing, try a normal line height with flex centering and preserve intentional spacing with `white-space: pre`. Keep the text editable. Rebuild both outputs and inspect the slide as well as the click change. A better match in one region can still leave differences elsewhere.
