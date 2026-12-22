"""Turn narrated scenes into a timed Hyperframes slideshow manifest and chapter list."""
import argparse
import json
import math
import re
from pathlib import Path


def plan(data):
    slides, chapters, t = [], [], 0
    for scene in data["scenes"]:
        sid = scene["id"]
        if not re.fullmatch(r"[A-Za-z][\w-]*", sid) or any(x["sceneId"] == sid for x in slides):
            raise ValueError(f"invalid or duplicate scene {sid}")
        start, stops = t, []
        for beat in scene["beats"]:
            text = beat["say"].strip()
            han = len(re.findall(r"[\u3400-\u9fff]", text))
            words = len(re.findall(r"[a-zA-Z0-9]+", text))
            voice = beat.get("voiceSeconds", han / 4 + words / 2.4)
            pause = beat.get("pause", 0.6)
            motion = beat.get("motion", 0)
            if not all(math.isfinite(v) and v >= 0 for v in [voice, pause, motion]) or not voice + pause + motion:
                raise ValueError(f"invalid timing in {sid}")
            t = round(t + max(voice, motion) + pause, 3)
            if t <= (stops[-1] if stops else start):
                raise ValueError("empty beat")
            stops.append(t)
        if not stops:
            raise ValueError(f"empty scene {sid}")
        slides.append(dict(sceneId=sid, startTime=start, endTime=t, fragments=stops))
        chapters.append({"start": start, "title": scene["title"]})
    if not slides:
        raise ValueError("empty talk")
    result = dict(seconds=t, chapters=chapters, manifest=dict(version=1, slides=slides))
    if "limitSeconds" in data:
        result["overSeconds"] = max(0, round(t - data["limitSeconds"], 3))
    return result


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("source", type=Path)
    args = ap.parse_args()
    print(json.dumps(plan(json.loads(args.source.read_text())), ensure_ascii=False, indent=2))
