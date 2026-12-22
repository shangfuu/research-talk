"""Preflight a draft. Only promote when playback evidence matches this exact build."""
import argparse
import io
import hashlib
import json
import re
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path
from lxml import etree as ET

from PIL import Image, ImageChops, ImageStat, ImageFilter


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(file):
    h = hashlib.sha256()
    with file.open("rb") as f:
        for block in iter(lambda: f.read(1048576), b""):
            h.update(block)
    return h.hexdigest()


def inspect(deck, expected, mode):
    with zipfile.ZipFile(deck) as z:
        names = sorted((n for n in z.namelist() if re.fullmatch('ppt/slides/slide[0-9]+.xml', n)),
                       key=lambda n: int(re.search('[0-9]+', n)[0]))
        require(len(names) == len(expected) > 0, "page count mismatch")
        for name, clicks in zip(names, expected):
            root = ET.fromstring(z.read(name))
            shapes = [e.get("id") for e in root.iter("{*}cNvPr")]
            nodes = list(root.iter("{*}cTn"))
            ids = [e.get("id") for e in nodes]
            require(len(shapes) == len(set(shapes)) and len(ids) == len(set(ids)), name+" duplicate IDs")
            require(all(e.get("spid") in shapes for e in root.iter("{*}spTgt")), name+" missing animation target")
            require(sum(e.get("nodeType") == "clickEffect" for e in nodes) == clicks, name+" click mismatch")
            if mode != "animated":
                require(not nodes and root.find("{*}transition") is None, name+" must be static")


def change_mask(before, after):
    """Mark regions changed by a click, suppressing video compression noise."""
    delta = ImageChops.difference(before, after)
    channels = delta.split()
    strongest = ImageChops.lighter(ImageChops.lighter(*channels[:2]), channels[2])
    # Eight-pixel cells, with at least a few significantly changed pixels.
    return strongest.point(lambda v: 255 if v >= 38 else 0).resize(
        (120, 68), Image.Resampling.BOX).point(lambda v: 255 if v >= 12 else 0)


def click_difference(reference, observed):
    """Compare where content changed, independently of static font substitutions."""
    def count(mask):
        return mask.histogram()[255]
    def covered(mask, other):
        return count(ImageChops.darker(mask, other.filter(ImageFilter.MaxFilter(3))))
    a, b = count(reference), count(observed)
    if max(a, b) < 4:
        return dict(status="small", expected=a, observed=b)
    recall = covered(reference, observed) / max(a, 1)
    precision = covered(observed, reference) / max(b, 1)
    status = "review" if min(recall, precision) < .65 else "aligned"
    return dict(status=status, expected=a, observed=b, recall=round(recall, 3), precision=round(precision, 3))


def frame_difference(ref, got):
    """Common thresholds for candidate captures and final evidence, in RGB levels."""
    def rgb(image):
        return image.convert("RGB").resize((960, 540))
    diff = ImageChops.difference(rgb(ref), rgb(got))
    mean = max(ImageStat.Stat(diff).mean)
    tiles = [(max(ImageStat.Stat(diff.crop((x, y, x+120, y+90))).mean), x, y)
             for x in range(0, 960, 120) for y in range(0, 540, 90)]
    peak, x, y = max(tiles)
    return dict(match=mean < 9 and peak < 32, mean=round(mean, 3),
                peak=round(peak, 3), tile=[x, y]), diff


def review(folder, project, config, evidence=None):
    cfg = json.loads(config.read_text())
    mode, target = cfg.get("mode", "animated"), cfg.get("target", "unknown")
    require(mode in ("guided", "animated", "static"), "unknown mode")
    manifest = re.search(r'hyperframes-slideshow\+json"[^>]*>(.*?)</script>', (project/"index.html").read_text(), re.S)
    require(manifest, "add a slideshow manifest before review")
    slides = json.loads(manifest[1])["slides"]
    expected, samples, end = [], [], 0
    for slide in slides:
        a, b, stops = slide["startTime"], slide["endTime"], slide["fragments"]
        require(a >= end and b > a and stops and stops[-1] <= b and all(x<y for x,y in zip([a]+stops, stops)), "invalid timeline")
        end = b
        cuts = [0] + (sorted(set(cfg.get("splits", {}).get(slide["sceneId"], []))) if mode=="animated" else []) + [len(stops)]
        for i, j in zip(cuts, cuts[1:]):
            require(j>i, "invalid page split")
            expected.append(j-i-1 if mode=="animated" else 0)
            for k in (range(i,j) if mode=="animated" else [j-1]):
                samples.append(dict(page=len(expected), scene=slide["sceneId"], step=k-i, time=round(max(a,stops[k]-.05),4)))
    files = [f for f in [folder/"deck.pptx", folder/"talk.mp4"] if f.is_file()]
    require(files, "no draft files")
    deck, video = folder/"deck.pptx", folder/"talk.mp4"
    if deck.exists():
        inspect(deck, expected, mode)
    if video.exists():
        duration = float(subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",video]))
        require(abs(duration-end)<.5, "video duration mismatch")
    report = dict(mode=mode, target=target, files={f.name:digest(f) for f in files},
                  config=digest(config), timeline=digest(project/"index.html"), samples=samples)
    report["sources"] = {str(f.relative_to(project)):digest(f) for f in sorted(project.rglob("*"))
                         if f.is_file() and not {".git","node_modules",".cache"}.intersection(f.relative_to(project).parts)}
    (folder/"review.json").write_text(json.dumps(report,indent=2))
    if not evidence:
        print("DRAFT · review.json written · playback review pending")
        return
    proof = json.loads(evidence.read_text())
    require(len(files)==2, "paired release requires both internal drafts")
    require(target in ("PowerPoint","Keynote","Impress"), "specify the actual target player")
    require(proof["review"]==digest(folder/"review.json") and proof["player"]==target, "stale evidence or wrong player")
    require(proof.get("playerVersion") and proof.get("notes"), "missing player version or review notes")
    require(proof["playbackChecked"] is True and proof["contentChecked"] is True, "review incomplete")
    require(len(proof["captures"])==len(samples), "missing playback captures")
    previous = None
    for sample, capture in zip(samples, proof["captures"]):
        path = evidence.parent/capture["file"]
        require(capture["sha256"]==digest(path), "changed capture")
        raw = subprocess.check_output(["ffmpeg","-loglevel","error","-ss",str(sample["time"]),"-i",video,
                                       "-frames:v","1","-f","image2pipe","-vcodec","png","-"])
        with Image.open(io.BytesIO(raw)) as ref, Image.open(path) as got:
            require(abs(got.width/got.height-ref.width/ref.height)<.02, "crop playback chrome first")
            metrics, _ = frame_difference(ref, got)
            require(metrics["match"], f"frame mismatch {sample}")
            pair = [im.convert("RGB").resize((960, 540)) for im in (ref, got)]
            if previous and previous[0] == sample["page"]:
                masks = [change_mask(a,b) for a,b in zip(previous[1],pair)]
                require(click_difference(*masks)["status"] != "review", f"reveal mismatch {sample}")
            previous = sample["page"], pair
    dest = folder.parent/"release"
    require(not dest.exists(), "use a fresh version for release")
    with tempfile.TemporaryDirectory(dir=folder.parent) as tmp:
        ready = Path(tmp)/"release"
        ready.mkdir()
        for f in files:
            shutil.copy2(f,ready/f.name)
            require(digest(ready/f.name)==report["files"][f.name], "draft changed during review")
        shutil.copy2(folder/"review.json",ready/"review.json")
        shutil.copy2(evidence,ready/"evidence.json")
        ready.rename(dest)
    print("Verified",dest)


if __name__=="__main__":
    ap=argparse.ArgumentParser()
    for name in ("folder","project","config"):
        ap.add_argument(name,type=Path)
    ap.add_argument("--evidence",type=Path)
    args=ap.parse_args()
    review(**vars(args))
