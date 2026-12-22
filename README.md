# Research Talk & Edit Studio

Turn a paper or an Overleaf project into an **editable PowerPoint deck and a narrated video**. Use the same research figures, speaker notes and animation sequence to rehearse a conference talk, defend a thesis or guide readers through a paper.

https://github.com/user-attachments/assets/c1f5c701-08b4-4b1c-a10d-1296649763ef

| Start with | Ask your agent | Skill |
| --- | --- | --- |
| A paper, thesis or experiment | “Build a seven-minute oral talk. Show the architecture before walking through the results.” | [Research Talk](skills/research-talk/README.md) |
| An existing presentation project | “Open Studio. Move the focus box on slide 5 and shorten the related work section.” | [Edit Studio](skills/edit-studio/SKILL.md) |

Describe the task in chat. The agent can choose the skill and carry the project forward when you ask for revisions.

[Research Talk user guide](skills/research-talk/README.md) · [Install](#install) · [Choose a format](#choose-a-format) · [Example runs](#example-runs) · [Edit a talk](#edit-a-talk) · [Verify playback](#verify-playback)

## Install

Choose **one** installation method. Each method gives you **Research Talk** for creating presentations and **Edit Studio** for revising them.

| Method | When to use it |
| --- | --- |
| [Install from GitHub in chat](#install-from-github-in-chat) | Codex users who want to paste one prompt |
| [Install the plugin](#install-the-plugin) | Codex and Claude Code users who manage plugins through a marketplace |
| [Install with npx](#install-with-npx) | Install standalone skills for one project or across projects |
| [Install manually](#install-manually) | Copy the files from an existing checkout or an offline ZIP |

The GitHub examples install from `main`. To try changes from a different branch, [test a local checkout](#test-a-local-checkout).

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

### Install manually

Download the repository ZIP and extract it, or clone the repository. From its root, copy both complete directories into your agent's skills folder. Their scripts and references must stay together so Studio can find the converter.

```bash
# Codex on macOS or Linux. For Claude Code use SKILLS="$HOME/.claude/skills".
SKILLS="${CODEX_HOME:-$HOME/.codex}/skills"
mkdir -p "$SKILLS"
for name in research-talk edit-studio; do
  if [ -e "$SKILLS/$name" ] || [ -L "$SKILLS/$name" ]; then
    echo "Keeping existing installation at $SKILLS/$name"
  else
    cp -R "skills/$name" "$SKILLS/"
  fi
done
```

For other agents, place [research-talk](skills/research-talk/) and [edit-studio](skills/edit-studio/) side by side in the agent's skills directory. For a project-only installation, use its project skills directory if supported.

### Try it

Start a fresh session. Ask “Use Research Talk to turn this paper into a seven-minute oral presentation.” Once you have a project, ask “Open Edit Studio for this talk.”

### Test a local checkout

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

### Rendering requirements

All methods install the workflows and scripts. For your first export, ask the agent to check the following dependencies and run `scripts/setup.sh` from the installed `research-talk` skill directory.

- **Conversion** requires Node.js 22+, npm, Python 3 with pip and Bash. The setup script checks for Puppeteer, headless Chrome, python-pptx, lxml and Pillow and installs missing dependencies.
- **Video** requires FFmpeg, ffprobe, Hyperframes and a narration source. Use a voice provider approved for your material, especially for unpublished work.
- **Playback review** requires access to the presentation app you plan to use on stage. You can build drafts on a different machine.

## Choose a format

| Format | PowerPoint | Narrated video | Typical use |
| --- | --- | --- | --- |
| `animated` | Advance through native click steps at your own pace | Follow the same steps in narration order | Conference talk or defense |
| `guided` | Keep the complete page for reading or printing | Zoom in, highlight the reading order, then return to the full page | Paper walkthrough |
| `static` | One fixed page per scene | Hold each page while the narrator speaks | Lecture or recorded notes |

**For a timed talk**, give the venue limit. The agent budgets for narration, figures, demonstrations and pauses. Ask it to move secondary results to an appendix if time is tight.

> 用這份 Overleaf 做 7 分鐘英文 oral talk。先用一個例子解釋方法，保留最關鍵的實驗比較，現場用 PowerPoint。

**For a paper walkthrough**, send the paper. The agent identifies the prerequisites and difficult steps, measures narration and adds reading time. It proceeds to the first draft without asking you to choose a duration.

> 幫我導讀這篇論文。投影片要能印出來，影片請帶我逐步看懂架構圖。

The agent traces claims to figures, tables and citations. For related work, it uses original diagrams where permitted and explains which limitation motivates the next method. Text and simple shapes can remain editable. Complex plots, equations and source figures may be images. See [authoring and timing](skills/research-talk/references/authoring.md) and [PowerPoint conversion](skills/research-talk/references/powerpoint.md).

## Example runs

These three drafts were generated with Gemini Neon High. The first two used the same thesis. The walkthrough had no preset duration.

| Brief | Format | Video length | Slides | Clicks |
| --- | --- | ---: | ---: | ---: |
| 7-minute conference talk in English | Animated | 6m 55s | 10 | 20 |
| 30-minute thesis defense in Mandarin | Animated | 28m 31s | 22 | 68 |
| [LoopFormer](https://arxiv.org/abs/2602.11451) walkthrough in Mandarin | Guided | 17m 38s | 11 | 0 |

Durations come from the MP4s. Click counts come from the PowerPoint animation XML. The walkthrough has zero clicks because the video carries the visual guidance. Target-player playback review is pending for all three examples.

## Edit a talk

Ask the agent to **open Edit Studio** for the generated `project/` folder. Keep this folder when you move or archive a talk. Studio reads the Hyperframes source and timeline. A standalone PPTX or PDF needs a separate reconstruction step.

1. **投影片 · Slides** — Drag text or focus boxes, resize with the corner handle, double-click plain text to edit it and adjust border colors. Background and decoration layers marked in the source stay out of the selection.
2. **影片 · Video** — Play the rendered MP4 for the base version. Switching views keeps the current time.
3. **比對 · Compare** — View the edited scene next to the base video. Edits appear on the video side after a new render.

Use the outline to reorder scenes or change pacing. For a change that affects only one animation step, select the element and describe the change to the agent. Dragging it shifts its entire animation.

> 第 5 頁先讓觀眾看完寫入步驟，再同時標出四個讀取位置。縮短相關工作，整場維持在七分鐘內。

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

For development, run `python3 -m unittest discover -s tests` to exercise timing and synthetic playback checks.

Original code by Shunit Haviv Hakimi, distributed under the [MIT license](LICENSE).

## Demo credits

The demo uses Figure 1a and the opening page of [LoopFormer](https://arxiv.org/abs/2602.11451) by Ahmadreza Jeddi, Marco Ciccone and Babak Taati (ICLR 2026). The animated paths illustrate the presentation controls.

Music by [Sascha Ende](https://ende.app), *Happy Beats / Business Moves Vol. 12* ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). The track was trimmed, faded and mixed with interface sounds.
