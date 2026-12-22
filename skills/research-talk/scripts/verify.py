"""Visual diagnostics for a paired draft. Never issue playback approval."""
import argparse
import concurrent.futures
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from lxml import etree as ET
from PIL import Image, ImageOps
from review import change_mask, click_difference, digest, frame_difference, review

HERE = Path(__file__).resolve().parent
IMAGE = "research-talk-impress:verify"


def plan_samples(project, report):
    source = (project / "index.html").read_text()
    manifest = re.search(r'hyperframes-slideshow\+json"[^>]*>(.*?)</script>', source, re.S)
    slides = json.loads(manifest[1])["slides"]
    by_id = {s["sceneId"]: s for s in slides}
    if len(by_id) != len(slides):
        raise ValueError("Duplicate scene ID")
    frames = []
    for i, sample in enumerate(report["samples"]):
        scene = by_id[sample["scene"]]
        if report["mode"] != "animated":
            # The handout has no animation. Review all guide beats against HTML only.
            for k, t in enumerate(scene["fragments"][:-1]):
                frames.append(dict(sample, step=k, time=round(max(scene["startTime"], t-.05), 4), start=scene["startTime"], player=None))
        frames.append(dict(sample, start=scene["startTime"], player=i))
    return frames


def click_plan(deck, report):
    """Allow delayed effects to finish before sampling the actual player."""
    plan = []
    with zipfile.ZipFile(deck) as z:
        for sample in report["samples"]:
            if sample["page"] != (plan[-1]["page"] if plan else 0):
                slide = ET.fromstring(z.read(f'ppt/slides/slide{sample["page"]}.xml'))
                waits = [0]
                for effect in slide.xpath('//*[@nodeType="clickEffect" or @nodeType="afterEffect" or @nodeType="withEffect"]'):
                    if effect.get("nodeType") == "clickEffect":
                        waits.append(0)
                    def longest(attr):
                        return max([int(v) for v in effect.xpath(".//@" + attr) if v.isdigit()] + [0])
                    waits[-1] = max(waits[-1], longest("delay") + longest("dur"))
            step = sample["step"] if report["mode"] == "animated" else 0
            plan.append(dict(sample, step=step, wait=max(.65, waits[step]/1000 + .2)))
    return plan


def run(cmd, timeout=300):
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    if r.returncode:
        raise RuntimeError((r.stderr or r.stdout or str(cmd[0]))[-700:])


def docker_ready():
    if not shutil.which("docker"):
        return False
    try:
        run(["docker", "image", "inspect", IMAGE], 8)
        return True
    except (OSError, RuntimeError, subprocess.TimeoutExpired):
        return False


def capture_player(deck, plan, dest, backend):
    if backend == "auto":
        if sys.platform == "win32" and os.environ.get("RESEARCH_TALK_POWERPOINT") == "1":
            backend = "powerpoint"
        elif docker_ready():
            backend = "impress"
        else:
            backend = "none"
    if backend == "none":
        return None
    (dest / "clicks.json").write_text(json.dumps(plan))
    timeout = int(sum(x["wait"] + 4 for x in plan) + 100)
    if backend == "impress":
        uid = f"{os.getuid()}:{os.getgid()}" if hasattr(os, "getuid") else "1000:1000"
        run(["docker", "run", "--rm", "--init", "--pull=never", "--network=none",
             "-u", uid, "-e", "HOME=/tmp", "-e", "LANG=C.UTF-8",
             "-v", f"{HERE/'capture_impress.py'}:/capture.py:ro",
             "-v", f"{deck}:/deck.pptx:ro", "-v", f"{dest}:/dest", IMAGE,
             "timeout", str(timeout-10), "xvfb-run", "-a", "-s", "-screen 0 1920x1080x24",
             "sh", "-ec", "openbox >/dev/null 2>&1 & python3 /capture.py /deck.pptx /dest/clicks.json /dest"], timeout)
    elif backend == "powerpoint":
        run(["powershell.exe", "-NoProfile", "-NonInteractive", "-File", HERE/"capture_powerpoint.ps1",
             deck, dest], timeout)
    else:
        raise ValueError("Unsupported player")
    return json.loads((dest / "player.json").read_text(encoding="utf-8-sig"))


def video_frame(video, item, file):
    run(["ffmpeg", "-nostdin", "-loglevel", "error", "-threads", "2", "-ss", str(item["time"]),
         "-i", video, "-frames:v", "1", "-threads", "1", file], 30)
    if not file.is_file():
        raise ValueError(f"No video frame at {item['time']}")


def collect(out, project, report, root, backend):
    frames = plan_samples(project, report)
    (root/"frames.json").write_text(json.dumps(frames))
    player_dir = root/"captures"
    player_dir.mkdir()
    problems = {}
    player = None
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        player_job = pool.submit(capture_player, out/"deck.pptx", click_plan(out/"deck.pptx", report), player_dir, backend)
        html = pool.submit(run, ["node", HERE/"capture_html.mjs", project, root/"frames.json", root], 120 + len(frames)*8)
        movies = [pool.submit(video_frame, out/"talk.mp4", f, root/f"video-{i}.png") for i, f in enumerate(frames)]
        for job in movies:
            job.result()
        for kind, job in [("html", html), ("player", player_job)]:
            try:
                value = job.result()
                if kind == "player":
                    player = value
            except (OSError, RuntimeError, subprocess.TimeoutExpired, ValueError) as exc:
                problems[kind] = str(exc)
    return frames, player, problems


def compare(root, frames, player, problems):
    previous = {}
    for i, item in enumerate(frames):
        with Image.open(root/f"video-{i}.png") as ref:
            current = {"video": ref.convert("RGB").resize((960, 540))}
            same_page = i > 0 and frames[i-1]["page"] == item["page"]
            if same_page:
                expected = change_mask(previous["video"], current["video"])
            for key, path in [("html", root/f"html-{i}.png"),
                              ("pptx", root/"captures"/f"player-{item['player']}.png")]:
                if key == "pptx" and (not player or item["player"] is None):
                    continue
                if not path.exists():
                    problems.setdefault(key, f"Missing {path.name}")
                    continue
                with Image.open(path) as image:
                    if abs(image.width/image.height - ref.width/ref.height) >= .02 or not image.getbbox():
                        problems.setdefault(key, f"Invalid viewport at {path.name}")
                        continue
                    item[key], diff = frame_difference(ref, image)
                    current[key] = image.convert("RGB").resize((960, 540))
                    if same_page and key in previous:
                        change = click_difference(expected, change_mask(previous[key], current[key]))
                        item[key]["change"] = change
                    heat = ImageOps.colorize(diff.convert("L").point(lambda n: min(n*4, 255)),
                                             "#101927", "#ff7946")
                    heat.save(root/f"{key}-diff-{i}.png")
            previous = current
    stats = {}
    for key in ["html", "pptx"]:
        expected = [f for f in frames if key == "html" or f["player"] is not None]
        checked = [f[key] for f in expected if key in f]
        stats[key] = dict(total=len(expected), checked=len(checked),
                          flagged=sum(not m["match"] for m in checked),
                          changes=sum("change" in m for m in checked),
                          review=sum(m.get("change", {}).get("status") == "review" for m in checked),
                          small=sum(m.get("change", {}).get("status") == "small" for m in checked))
    return stats


def publish(root, report, frames, player, problems, fingerprint):
    stats = compare(root, frames, player, problems)
    data = dict(target=report["target"], mode=report["mode"], review=fingerprint,
                player=player, problems=problems, stats=stats, frames=frames)
    if player and not problems and stats["pptx"]["checked"] == stats["pptx"]["total"]:
        # An unapproved evidence template. A different target player cannot use these captures.
        proof = dict(review=fingerprint, player=player["player"], playerVersion=player["version"],
                     playbackChecked=False, contentChecked=False, notes="", captures=[])
        for i in range(stats["pptx"]["total"]):
            name = f"captures/player-{i}.png"
            proof["captures"].append(dict(file=name, sha256=digest(root/name)))
        (root/"pending.json").write_text(json.dumps(proof, indent=2))
    payload = json.dumps(data, ensure_ascii=True, indent=2)
    (root/"results.json").write_text(payload)
    template = (HERE/"verify.html").read_text(encoding="utf-8")
    (root/"index.html").write_text(template.replace("/*REPORT*/", payload.replace("<", r"\u003c")), encoding="utf-8")
    print(json.dumps(dict(player=player, stats=stats, problems=problems)))
    return bool(player and player["player"] == report["target"] and not problems and
                all(d["checked"] == d["total"] and not d["flagged"] and not d["review"]
                    and not d["small"] for d in stats.values()))


def verify(out, project, config, backend):
    out, project, config = [f.resolve() for f in (out, project, config)]
    review(out, project, config)
    fingerprint = digest(out/"review.json")
    report = json.loads((out/"review.json").read_text())
    if len(report["files"]) != 2:
        print("Visual comparison needs both deck.pptx and talk.mp4")
        return False
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        root = Path(tmp)
        frames, player, problems = collect(out, project, report, root, backend)
        review(out, project, config)
        if digest(out/"review.json") != fingerprint:
            raise ValueError("Build changed during verification")
        ok = publish(root, report, frames, player, problems, fingerprint)
        target = out/"verify"
        # Swap only a previous generated report. Preserve older player evidence for audits.
        previous = None
        if target.exists():
            if target.is_symlink() or not (target/"results.json").is_file():
                raise ValueError("Unrecognized output folder: " + str(target))
            previous = out/("verify-" + root.name)
            target.rename(previous)
        try:
            root.rename(target)
        except OSError:
            if previous:
                previous.rename(target)
            raise
        print("Draft diagnostics:", target/"index.html")
        return ok


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    for arg in ("out", "project", "config"):
        ap.add_argument(arg, type=Path)
    ap.add_argument("--backend", choices=("auto", "impress", "powerpoint", "none"), default="auto")
    ap.add_argument("--strict", action="store_true", help="exit 2 on a different player, missing frames, differences or inconclusive reveals")
    args = ap.parse_args()
    passed = verify(args.out, args.project, args.config, args.backend)
    if args.strict and not passed:
        sys.exit(2)
