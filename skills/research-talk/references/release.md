# Paired delivery

Use out/deck.pptx and out/talk.mp4 for drafts in a fresh version directory. Generate both internally for a paired review even when delivering one. Studio uses baked/ and pptx.config.json in place of project/ and config.json. Run from the version directory with S pointing to research-talk/scripts.

```sh
python3 "$S/review.py" out project config.json
```

This checks slide and click counts, XML targets, static timing, duration and writes out/review.json. A draft alone can receive partial checks. Repair errors at the source. Inspect actual playback in the requested PowerPoint, Keynote or Impress version. Use `python3 "$S/players.py"` to discover local candidates. Check installed applications on the host or transfer the exact drafts and report to the venue machine with permission. LibreOffice can provide layout diagnostics for PowerPoint but cannot certify its animations. Without the requested player or evidence, keep the draft and identify the missing test.

Compare every reported stop with the corresponding movie frame. Capture the presentation viewport alone as PNG in sample order. Also watch transitions between stops for target, order, direction, overlapping movement, text clipping, fonts, spoken claims, audio and captions. Test the entire held page in static mode and every declared guide in guided mode. Inspect small numbers and focus boxes manually. Frame averages can miss local defects.

After actual playback review, write evidence.json containing the SHA-256 of out/review.json as review, the exact target as player, playerVersion, review notes, boolean playbackChecked and contentChecked, and captures as an ordered array of objects with file (relative to evidence.json) and sha256. Never substitute movie stills or HTML previews for player captures. Use sha256sum or Python hashlib. Run

```sh
python3 "$S/review.py" out project config.json --evidence evidence.json
```

Only release/ is verified. The script checks evidence and compares captures to MP4 frames. It relies on the reviewer's attestation for playback and semantics. Fix and rerun mismatches with new evidence. Never reuse approval after a change. Retain captures in the version directory. Render and inspect any separate PDF or appendix independently.
