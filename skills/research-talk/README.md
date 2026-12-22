# Research Talk

**Turn a research paper into a talk you can present, a video you can rehearse with, or a walkthrough you can study.**

Give your agent a PDF, an arXiv link or an Overleaf project. Research Talk builds an editable PowerPoint deck and a narrated video from the same figures, claims and speaker notes. You can advance the slides at your own pace on stage or let the narration guide you through the method.

[Install](#install) · [Try a prompt](#try-a-prompt) · [See a worked example](#a-paper-walkthrough-in-practice) · [Edit a draft](#edit-a-draft)

## Install

Choose one method to install **Research Talk** and **Edit Studio** together. The GitHub examples require repository access and both skills on the default branch. For a PR, see [local testing](../../README.md#test-a-local-checkout).

### From GitHub in Codex chat

Paste this into Codex.

```text
Use $skill-installer to install both skills from https://github.com/shangfuu/research-talk
Paths: skills/research-talk and skills/edit-studio
```

### As a plugin

**Codex** — run in a terminal.

```bash
codex plugin marketplace add shangfuu/research-talk
codex plugin add research-talk@research-talk
```

**Claude Code** — enter each command in chat.

```text
/plugin marketplace add shangfuu/research-talk
/plugin install research-talk@research-talk
```

### Install with npx

Run the [Skills CLI](https://github.com/vercel-labs/skills) from the project where you want to use the skills. Select your agent when prompted.

```bash
npx skills add shangfuu/research-talk --skill research-talk edit-studio
```

Add `-a codex` or `-a claude-code` to choose an agent directly. Use `-p` for this project or `-g` for all your projects. To test a local branch, replace `shangfuu/research-talk` with the absolute path to your checkout and run the command from a separate project.

### By hand

From a downloaded or cloned repository, copy the complete `skills/research-talk/` and `skills/edit-studio/` folders into the same skills directory. Use `~/.codex/skills/` for a default Codex installation or `~/.claude/skills/` for Claude Code. See [manual installation](../../README.md#install-manually) for copy commands.

After any method, start a fresh session and check the [rendering requirements](../../README.md#rendering-requirements) before your first export.

## Try a prompt

Attach your paper or point the agent to your project folder. Ask in plain language. With the Claude Code plugin you can also invoke `/research-talk:research-talk` to create a talk or `/research-talk:edit-studio` to edit one.

### Conference oral

> Turn this Overleaf project into a seven-minute talk in English. Start with one failure case, explain the method using the original architecture figure, and show the strongest comparison. Put the ablations in backup slides. I'll present in PowerPoint.

For a fixed time slot, the agent budgets for speech, demos and pauses. It can move a secondary result to the appendix to leave enough time for the audience to read a figure.

### Thesis defense

> 用這份碩論準備 30 分鐘口試。用繁體中文講解，保留英文技術名詞。介紹相關研究時，請用原論文的架構圖說明方法差異，再用消融實驗解釋設計選擇。附上逐頁講稿。

The agent organizes the defense into chapters and traces claims back to source figures, tables and citations. Where permitted, it uses original diagrams from related work and credits them on the slide.

### Paper walkthrough

> Walk me through [LoopFormer](https://arxiv.org/abs/2602.11451). Explain Figure 1 before the algorithms. Give me printable slides and a narrated video that shows where to look.

**No duration prompt is required.** The agent plans the explanation, measures the narration and adds time to read equations and compare results. Watch the first draft, then ask for changes such as “Spend less time on the background and walk through the second algorithm with an example.”

## Choose how the slides and video work together

| Format | During the presentation | In the video |
| --- | --- | --- |
| **Animated** | Click to reveal each step of the method. | The same steps follow the narration. |
| **Guided** | Read or print the complete slide. | Highlights and zooms guide the eye, then return to the full slide. |
| **Static** | Each slide stays fixed. | The narrator explains each page without motion between slide changes. |

You can request a specific format or let the agent choose from the brief. A live talk usually benefits from click steps. A reading group may want a complete handout with a guided video.

## A paper walkthrough in practice

For *LoopFormer*, the agent planned time for the architecture in Figure 1, two algorithms, the modulation equations and comparisons with earlier methods. The Mandarin walkthrough ran **17 minutes 38 seconds**. Its 11 printable slides contained zero click animations. The video carried the visual guidance.

The same workflow also produced two timed talks from a single thesis.

| Example draft | Video length | Slides | PowerPoint clicks |
| --- | ---: | ---: | ---: |
| Seven-minute English conference oral | 6m 55s | 10 | 20 |
| Thirty-minute Mandarin thesis defense | 28m 31s | 22 | 68 |
| Mandarin LoopFormer walkthrough | 17m 38s | 11 | 0 |

These are measured draft outputs from Gemini Neon High. The click counts come from the PPTX files. Playback in the target presentation app remains unverified.

## Edit a draft

Keep the generated `project/` folder alongside the exported files. It contains the editable scenes, local assets and animation timeline used by [Edit Studio](../../README.md#edit-a-talk).

> Open Edit Studio for this talk. On slide 5, finish the write operation before highlighting the four parallel reads. Keep the talk under seven minutes.

Drag labels and focus boxes, double-click plain text, or ask the agent to revise a specific animation step. Switch between the slide, the rendered video and a side-by-side comparison without losing your place. Studio saves a draft and queues a new version when you press **Run**.

## What to keep and what to check

| File | Use it for |
| --- | --- |
| `out/deck.pptx` | Presenting and editing native text and shapes. Detailed diagrams and equations may remain images. |
| `out/talk.mp4` | Watching the explanation or rehearsing against the clock. |
| `sources.json` | Tracing claims and figure crops to their sources. |
| `script.json` and `timing.json` | Revising narration and pacing. |
| `out/review.json` | Finding the slide and video timestamps to inspect before presenting. |

**Before you present**, play the deck in the app you'll use at the venue. Studio compares the editable scene with the rendered video. To check native playback, capture the listed stops in PowerPoint, Keynote or Impress and watch the transitions between them. The [release checklist](references/release.md) explains how to compare those captures with video frames and record the review.

For implementation details, see the [agent instructions](SKILL.md), [scene and narration guide](references/authoring.md) and [PowerPoint converter](references/powerpoint.md).
