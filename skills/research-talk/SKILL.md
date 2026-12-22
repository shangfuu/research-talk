---
name: research-talk
description: Create research slides, editable PowerPoint, narrated paper walkthroughs and synchronized videos from papers, Overleaf, experiments or Hyperframes. Use for oral talks, thesis defenses, journal clubs, 論文導讀, 口試, 研究簡報 and delivery checks. Use edit-studio for interactive changes to an existing project.
---

# Research Talk

Start from the user's paper, evidence and venue. Match the language of the requested talk and keep technical labels consistent with source figures. Users can describe the task in chat without choosing a command.

## Decide the brief

- **Paper walkthrough / 論文導讀**. Start from the paper alone. Infer the prerequisites, identify the difficult operations and select the comparisons needed to understand the result. Allocate time from those beats, narration and reading pauses. Give a brief rationale for the estimate while proceeding directly through the first draft. Never ask for minutes, show duration presets or wait for approval of the estimate. Honor a volunteered constraint. On feedback like “讀取那段太快”, extend that explanation and retime the rest. Preserve unrelated material.
- **Conference oral or defense**. Respect the supplied time limit including demos and pauses. For a 5–10 minute oral, prioritize a single research question, a concrete example, method, decisive comparison and limitation. For a long defense, use chapters and return to the research question between them. Put backup material in a separate appendix outside the paired timeline. Trim secondary content before accelerating speech.
- **Known deadline missing a hard limit**. Ask only for consequential missing information. Use chat options when available, free text otherwise. For an unspecified presentation app, continue drafting, detect available players and ask about the actual venue before final verification. Keep the production OS and venue separate.

## Build one project

1. Read the actual TeX inputs, captions, cited papers, tables and experiment media. Keep a source ledger with scene ID, claim, source file or URL, figure/table/page, crop and any transformations. Resolve conflicts before asserting a result. Preserve units, comparison direction, uncertainty, dataset and baseline. Mark unavailable evidence.
2. For related work use the cited method's original diagram where permitted, credit author/year and figure near it, and explain the specific limitation the next slide addresses. Inspect rendered PDFs for vector drawings and composite panels. Prefer original artwork over rebuilt boxes. Label explanatory redraws, verify arrows against the source, and never generate empirical results. Put native text and numbers beside figures. Inspect at presentation size for legibility.
3. Storyboard one claim per scene. Show the whole architecture, focus in reading order, then return to the whole. Use one stable visual vocabulary. For a write followed by parallel reads, finish the write before highlighting the shared state and simultaneous reads. Keep mathematical objects, legends and callouts visible long enough to follow.
4. Follow [authoring](references/authoring.md) to time the script and build the Hyperframes project. Default to animated for a live talk, guided for a paper walkthrough and static for a fixed-page lecture. Honor explicit choices. Keep figures, notes, narration, subtitles, chapters and deck tied to the same scene IDs and stops.
5. Use [PowerPoint conversion](references/powerpoint.md) for extraction and native shapes. Use [release checks](references/release.md) on every build, including custom commands and edits. Deliver only requested formats. Distinguish a draft from verified files and state the tested player. Keep the source project for follow-up edits.

## Verify paired drafts

Run `scripts/verify.py` for every paired build as described in [release checks](references/release.md). Inspect the visual report, starting with changed regions that disagree or are too small to judge. Correct confirmed defects at their source in a new version and repeat the affected checks and full comparison. Keep the original draft. Report the actual player, coverage, missing checks and unresolved flags. A change-region match does not verify motion between stops. Never mark playback complete from a diagnostic report alone.
