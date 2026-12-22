# Paired delivery

Use out/deck.pptx and out/talk.mp4 for drafts in a fresh version directory. Generate both internally for a paired review even when delivering one. Studio uses baked/ and pptx.config.json in place of project/ and config.json. Run from the version directory with S pointing to research-talk/scripts.

```sh
python3 "$S/verify.py" out project config.json
```

This runs the structural checks in `review.py`, generates `out/review.json` and compares the paired outputs in `out/verify/index.html`. A single output gets structural checks only. Use `review.py` alone for structural checks on a partial draft.

## Capture options

Use the existing Chrome and Puppeteer dependencies from `setup.sh`. Run only trusted projects because HTML scenes execute JavaScript. The default backend captures HTML and MP4 automatically and uses the local Impress image when available. No images are downloaded at verification time.

- **Impress**. With Docker, build this optional local image once. The slideshow runs on a private Xvfb display with networking disabled. Only the deck, capture script and capture directory are mounted. Set `--backend impress` to request it explicitly. The container includes Noto CJK, Carlito and Liberation. Font substitution can affect layout.
- **PowerPoint on Windows**. Experimental. Use `--backend powerpoint` on a dedicated, unobstructed 16:9 desktop with PowerPoint and Windows PowerShell. This opens the deck read-only and captures the foreground presentation window. Notifications and overlays can be recorded. Opt in to this behavior for subsequent auto runs with `RESEARCH_TALK_POWERPOINT=1`. Leave it unset on a shared desktop.
- **No automatic player**. Use `--backend none` for HTML versus video only. For Keynote or PowerPoint on macOS use the actual-player evidence procedure below. Missing captures are reported as unchecked.

```sh
docker build -t research-talk-impress:verify - < "$S/Dockerfile.impress"
python3 "$S/verify.py" out project config.json --backend impress --strict
```

## Read the diagnostics

The report uses individual scene timelines in headless Chrome. Complex overlapping tracks, dynamic media and font loading can differ from the full Hyperframes renderer. Animated mode compares the end of each click state. Guided and static modes compare HTML to MP4 at each manifest stop and sample the deck once at the final state per slide. Choose a final hold matching the handout. In guided mode confirm intentional extra highlights separately.

Read `out/verify/results.json`. First inspect missing captures and the Check reveals filter. The verifier compares regions changed since the preceding stop on the same page. It flags overlap below 65% in either direction with a one-cell tolerance and reports fewer than four changed cells as inconclusive. Separately, it flags a frame if any channel has a mean absolute error of at least 9 across the 960 × 540 image or 32 in any of 48 tiles. These are sensitivity settings, not proof of an error. Inspect the original PNGs and difference maps. Fix confirmed issues in a new version and repeat. Never tune the thresholds to pass a draft.

The default command reports discrepancies without preventing access to drafts. `--strict` returns exit code 2 for missing data, a player mismatch, suspicious or inconclusive reveals, or frames outside tolerance. Structural errors fail either command. A report and any `pending.json` contain diagnostics only. Keep previous captures with their version.

## Playback evidence

If the recorded player matches the target, copy `out/verify/pending.json` to `out/verify/evidence.json` after inspecting the captures. Fill in the review notes and attestations only after the actual review. Pass that file path to the command below. Otherwise collect fresh evidence from the requested player.

Inspect actual playback in the requested PowerPoint, Keynote or Impress version. Use `python3 "$S/players.py"` to discover local candidates. Check installed applications on the host or transfer the exact drafts and report to the venue machine with permission. LibreOffice can provide layout diagnostics for PowerPoint but cannot certify its animations. Without the requested player or evidence, keep the draft and identify the missing test.

Compare every reported stop with the corresponding movie frame. Capture the presentation viewport alone as PNG in sample order. Also watch transitions between stops for target, order, direction, overlapping movement, text clipping, fonts, spoken claims, audio and captions. Test the entire held page in static mode and every declared guide in guided mode. Inspect small numbers and focus boxes manually. Frame averages can miss local defects.

After actual playback review, write evidence.json containing the SHA-256 of out/review.json as review, the exact target as player, playerVersion, review notes, boolean playbackChecked and contentChecked, and captures as an ordered array of objects with file (relative to evidence.json) and sha256. Never substitute movie stills or HTML previews for player captures. Use sha256sum or Python hashlib. Run

```sh
python3 "$S/review.py" out project config.json --evidence evidence.json
```

Only release/ is verified. The script checks evidence and compares captures to MP4 frames. It relies on the reviewer's attestation for playback and semantics. Fix and rerun mismatches with new evidence. Never reuse approval after a change. Retain captures in the version directory. Render and inspect any separate PDF or appendix independently.
