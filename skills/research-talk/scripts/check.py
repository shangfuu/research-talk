"""research-talk · step 3: verify a built deck.

1. Animation XML: every animation target exists, timing node ids are unique (PowerPoint repairs or
   rejects the file otherwise).
2. Mid-animation captures: text that changes right after a stop (e.g. a counter caught at 821 of 824)
   — fix by giving that step a longer slot or finishing the tween earlier, then re-extract.
3. Contact sheets of the --debug-static deck (one page per click state) through LibreOffice, to compare
   with the Hyperframes original by eye.

usage: python3 check.py --extract <dir> --deck <deck.pptx> [--debug <debug.pptx>] [--sheets <dir>]
"""
import argparse
import glob
import json
import re
import shutil
import subprocess
import zipfile
from pathlib import Path

from lxml import etree

ap = argparse.ArgumentParser()
ap.add_argument("--extract", required=True)
ap.add_argument("--deck", required=True)
ap.add_argument("--debug")
ap.add_argument("--sheets")
A = ap.parse_args()
ok = True

# 1. animation xml
z = zipfile.ZipFile(A.deck)
names = sorted([n for n in z.namelist() if re.match(r"ppt/slides/slide\d+\.xml$", n)], key=lambda n: int(re.findall(r"\d+", n)[0]))
clicks = 0
for n in names:
    r = etree.fromstring(z.read(n))
    ids = [e.get("id") for e in r.iter("{*}cNvPr")]
    tg = [e.get("spid") for e in r.iter("{*}spTgt")]
    ctn = [e.get("id") for e in r.iter("{*}cTn")]
    clicks += sum(1 for e in r.iter("{*}cTn") if e.get("nodeType") == "clickEffect")
    bad = []
    if set(tg) - set(ids):
        bad.append(f"missing targets {sorted(set(tg) - set(ids))[:5]}")
    if len(ctn) != len(set(ctn)):
        bad.append("duplicate cTn ids")
    if len(ids) != len(set(ids)):
        bad.append("duplicate shape ids")
    if bad:
        ok = False
        print(f"✗ {n}: {'; '.join(bad)}")
print(f"{'✓' if ok else '✗'} animation xml · {len(names)} slides · {clicks} clicks")

# 2. mid-animation captures
X = json.loads((Path(A.extract) / "extract.json").read_text())
flag = 0
for s in X["slides"]:
    for u in s["units"]:
        for a, b in zip(u["states"], u["states"][1:]):
            if b["from"] == a["to"] + 1 and b["delayIn"] < 0.25 and u["kind"] == "text":
                ta = "".join(r.get("t", "") for r in a["d"].get("runs", []))
                tb = "".join(r.get("t", "") for r in b["d"].get("runs", []))
                if ta != tb:
                    flag += 1
                    print(f"⚠ {s['id']} stop {a['to']}: text {ta[:30]!r} becomes {tb[:30]!r} right after the stop (caught mid-animation?)")
print(f"{'✓' if not flag else '⚠'} mid-animation scan · {flag} suspicious")

# 3. contact sheets
if A.debug and A.sheets:
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        print("· LibreOffice not found — skipping contact sheets")
    else:
        from PIL import Image
        out = Path(A.sheets)
        out.mkdir(parents=True, exist_ok=True)
        subprocess.run([soffice, "--headless", "--convert-to", "pdf", "--outdir", str(out), A.debug], check=True, capture_output=True, timeout=900)
        pdf = out / (Path(A.debug).stem + ".pdf")
        for f in out.glob("pg-*.png"):
            f.unlink()
        subprocess.run(["pdftoppm", "-r", "30", "-png", str(pdf), str(out / "pg")], check=True)
        pages = sorted(glob.glob(str(out / "pg-*.png")))
        for c in range(0, len(pages), 12):
            ims = [Image.open(p) for p in pages[c:c + 12]]
            w, h = ims[0].size
            sheet = Image.new("RGB", (w * 3, h * 4), "white")
            for i, im in enumerate(ims):
                sheet.paste(im, ((i % 3) * w, (i // 3) * h))
            sheet.save(out / f"sheet{c // 12:02d}.png")
        print(f"· {len(pages)} click states → {out}/sheet*.png (pdf: {pdf})")
raise SystemExit(0 if ok else 1)
