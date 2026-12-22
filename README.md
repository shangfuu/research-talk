# Research Talk & Edit Studio

Turn a paper or an Overleaf project into an **editable PowerPoint deck and a narrated video**. Use the same research figures, speaker notes and animation sequence to rehearse a conference talk, defend a thesis or guide readers through a paper.

https://github.com/user-attachments/assets/5ca576a5-af4c-4da4-9c04-4fc4289ae29b

| Start with | Ask your agent | Skill |
| --- | --- | --- |
| A paper, thesis or experiment | “Build a seven-minute oral talk. Show the architecture before walking through the results.” | [Research Talk](skills/research-talk/README.md) |
| An existing presentation project | “Open Studio. Move the focus box on slide 5 and shorten the related work section.” | [Edit Studio](skills/edit-studio/SKILL.md) |

Describe the task in chat. The agent can choose the skill and carry the project forward when you ask for revisions.

[Research Talk user guide](skills/research-talk/README.md) · [Install](#install) · [Try it](#try-it) · [Choose a format](#choose-a-format) · [Edit a talk](#edit-a-talk) · [Verify playback](#verify-playback)

## Install

Choose **one** installation method. Each method gives you **Research Talk** for creating presentations and **Edit Studio** for revising them.

| Method | When to use it |
| --- | --- |
| [Install from GitHub in chat](#install-from-github-in-chat) | Codex users who want to paste one prompt |
| [Install the plugin](#install-the-plugin) | Codex and Claude Code users who manage plugins through a marketplace |
| [Install with npx](#install-with-npx) | Install standalone skills for one project or across projects |
| [Install manually](skills/research-talk/README.md#by-hand) | Copy the files from an existing checkout or an offline ZIP |

### Install from GitHub in chat

Paste this into Codex. The built-in `$skill-installer` can install both folders in one request.

```text
Use $skill-installer to install both skills from https://github.com/shangfuu/research-talk
Paths: skills/research-talk and skills/edit-studio
```

Or ask in Chinese.

```text
請用 $skill-installer 從 https://github.com/shangfuu/research-talk
安裝 skills/research-talk 和 skills/edit-studio 兩個技能。
```

<details>
<summary>Run the same Codex installer from a terminal</summary>

```bash
python3 "${CODEX_HOME:-$HOME/.codex}/skills/.system/skill-installer/scripts/install-skill-from-github.py" \
  --repo shangfuu/research-talk \
  --path skills/research-talk skills/edit-studio
```

For a published branch or tag, append `--ref BRANCH_OR_TAG`. The installer leaves existing skill directories in place. If you already have a local copy or symlink, check where it points before changing installations.

</details>

### Install the plugin

**Codex** — run these commands in a terminal.

```bash
codex plugin marketplace add shangfuu/research-talk
codex plugin add research-talk@research-talk
```

**Claude Code** — enter these commands one at a time in chat.

```text
/plugin marketplace add shangfuu/research-talk
/plugin install research-talk@research-talk
```

The Claude Code plugin exposes `/research-talk:research-talk` and `/research-talk:edit-studio`.

### Install with npx

Run the [Skills CLI](https://github.com/vercel-labs/skills) from the project where you want to use the skills. Select your agent when prompted.

```bash
npx skills add shangfuu/research-talk --skill research-talk edit-studio
```

Add `-a codex` or `-a claude-code` to choose an agent directly. Use `-p` for this project or `-g` for all your projects. To test a local branch, replace `shangfuu/research-talk` with the absolute path to your checkout and run the command from a separate project.


## Try it

**1. Create a talk.** Start a fresh session and attach a paper or share its URL.

```text
Use Research Talk to turn this paper into a seven-minute oral presentation.
Give me an editable PowerPoint deck and a narrated rehearsal video.
```

**2. Edit the draft.** Once the project is ready, continue in the same chat.

```text
Open Edit Studio for this talk.
```

<details>
<summary>What needs to be installed for the first export?</summary>

Ask the agent to check the tools below and run `scripts/setup.sh` from the installed `research-talk` skill directory.

- **Conversion** requires Node.js 22+, npm, Python 3 with pip and Bash. The setup script checks for Puppeteer, headless Chrome, python-pptx, lxml and Pillow and installs missing dependencies.
- **Video** requires FFmpeg, ffprobe, Hyperframes and a narration source. Use a voice provider approved for your material, especially for unpublished work.
- **Playback review** requires access to the presentation app you plan to use on stage. You can build drafts on a different machine.

</details>

## Choose a format

| Format | PowerPoint | Narrated video | Typical use |
| --- | --- | --- | --- |
| `animated` | Advance through native click steps at your own pace | Follow the same steps in narration order | Conference talk or defense |
| `guided` | Keep the complete page for reading or printing | Zoom in, highlight the reading order, then return to the full page | Paper walkthrough |
| `static` | One fixed page per scene | Hold each page while the narrator speaks | Lecture or recorded notes |

Choose a format in your prompt or let the agent infer it from the occasion.

**Animated · Conference talk**

```text
Use this Overleaf project for a seven-minute talk in English.
Start with one example, reveal the method one click at a time,
and keep the strongest comparison. I’ll present in PowerPoint.
```

**Guided · Paper walkthrough**

```text
Make printable slides for this paper. In the video, walk me through
the architecture diagram one component at a time.
```

For a walkthrough, the agent estimates the length from the explanation, measured narration and reading pauses. You can ask for a shorter or deeper version after watching the draft.

**Static · Recorded lecture**

```text
Turn these lecture notes into slides and a narrated video.
Hold each slide still while you explain it. Change the image only
when you move to the next slide.
```

The agent traces claims to figures, tables and citations. For related work, it uses original diagrams where permitted and explains which limitation motivates the next method. Text and simple shapes can remain editable. Complex plots, equations and source figures may be images. See [authoring and timing](skills/research-talk/references/authoring.md) and [PowerPoint conversion](skills/research-talk/references/powerpoint.md).

## Edit a talk

In the same chat where you created the talk, ask your agent to open the editor.

```text
Use /edit-studio to open this talk so I can edit the slides and adjust the timing.
```

In a new chat, replace the example path with the path to your generated `project/` folder.

```text
Use /edit-studio to open ~/talks/thesis-defense/project/ so I can edit my thesis defense slides.
```

Keep the `project/` folder when you move or archive a talk. Studio reads the Hyperframes source and timeline. A standalone PPTX or PDF needs a separate reconstruction step.

1. **投影片 · Slides** — Drag text or focus boxes, resize with the corner handle, double-click plain text to edit it and adjust border colors. Background and decoration layers marked in the source stay out of the selection.
2. **影片 · Video** — Play the rendered MP4 for the base version. Switching views keeps the current time.
3. **比對 · Compare** — View the edited scene next to the base video. Edits appear on the video side after a new render.

Use the outline to reorder scenes or change pacing. For a change that affects only one animation step, select the element and describe the change to the agent. Dragging it shifts its entire animation.

```text
On slide 5, finish the write step before highlighting all four reads together.
Shorten the related work section to keep the talk under seven minutes.
```

Studio saves the draft locally. **執行 / Run** queues a version for the connected agent to process. If the agent is offline, resume the session in chat to pick up the queued request. The original project stays intact.

<details>
<summary>Start the editor manually</summary>

Run from the repository root. Set TALK to the directory containing the generated project and config.

```bash
TALK="/absolute/path/to/talk"
node skills/edit-studio/scripts/serve.mjs \
  --project "$TALK/project" \
  --config "$TALK/config.json" \
  --video "$TALK/out/talk.mp4" \
  --runs "$TALK/edit-studio"
```

Open the URL printed by the server, normally [localhost on port 4810](http://127.0.0.1:4810/). Omit `--video` if the first render is pending. Starting the server alone leaves queued requests waiting for an agent. See the [session guide](skills/edit-studio/references/session.md) for the agent workflow, custom render commands and existing runs.

</details>

## Verify playback

| Location | What to expect |
| --- | --- |
| `project/` | Editable scenes, media, speaker notes and timeline |
| `script.json`, `timing.json`, `sources.json` | Narration, measured timing and source references |
| `out/deck.pptx`, `out/talk.mp4` | Drafts for review |
| `out/review.json` | File hashes and the ordered playback samples to inspect |
| `release/` | Paired files promoted after the evidence check passes |

**Before presenting**, open the draft in the intended player. A Studio comparison shows the HTML scene and MP4. PowerPoint, Keynote and Impress can display the same deck differently.

1. Run the draft checks for slide count, animation targets, click counts and video duration.
2. Capture each listed stop in the target application. Watch transitions between stops and check the direction of movement, small labels, equations and narration. When PowerPoint is the target, LibreOffice can help diagnose layout problems while PowerPoint playback remains pending.
3. Follow the [release checklist](skills/research-talk/references/release.md) to compare captures against video frames and record the review. The reviewer confirms motion and content. Recheck after edits.

## License

Copyright © 2026 [shangfuu](https://github.com/shangfuu). Research Talk and Edit Studio are available under the [MIT License](LICENSE).

The MIT License covers the code and documentation in this repository. Third-party materials in the demo and in presentations you create retain their own licenses.

## Demo credits

- **Paper and figure.** The demo shows the first page and Figure 1a of [LoopFormer](https://arxiv.org/abs/2602.11451) by Ahmadreza Jeddi, Marco Ciccone and Babak Taati ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). We cropped the figure and added labels and animated highlights.
- **Music.** *Happy Beats / Business Moves Vol. 12* by [Sascha Ende](https://ende.app) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). We trimmed the track, added fades and mixed in interface sounds.
- **Sound effects.** [Interface Sounds](https://kenney.nl/assets/interface-sounds) by Kenney ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)).
