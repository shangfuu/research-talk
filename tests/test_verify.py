"""Deterministic regression cases for the diagnostics, without a desktop player."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"skills/research-talk/scripts"))
from verify import change_mask, click_difference, frame_difference, plan_samples, publish, capture_player


class Verify(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.blank = Image.new("RGB", (960, 540), "white")
        self.report = dict(target="PowerPoint", mode="animated",
                           samples=[dict(page=1, scene="intro", step=i, time=t)
                                    for i,t in enumerate([.95,1.95])])
        data = {"slides": [dict(sceneId="intro", startTime=0, fragments=[1,2])]}
        (self.root/"index.html").write_text('<script type="application/hyperframes-slideshow+json">'
                                            +json.dumps(data)+'</script>')

    def square(self, x):
        frame = self.blank.copy()
        ImageDraw.Draw(frame).rectangle((x,80,x+35,115), fill="red")
        return frame

    def test_wrong_target_even_when_frame_average_passes(self):
        one, two = self.square(50), self.square(500)
        self.assertTrue(frame_difference(one, two)[0]["match"])
        baseline = change_mask(self.blank, one)
        for wrong in (self.blank, two):
            self.assertEqual(click_difference(baseline, change_mask(self.blank, wrong))["status"], "review")
        shifted = change_mask(self.blank, self.square(52))
        self.assertEqual(click_difference(baseline, shifted)["status"], "aligned")

    def test_static_and_guided_use_one_deck_capture(self):
        for mode in ("static", "guided"):
            self.report.update(mode=mode)
            self.report["samples"] = self.report["samples"][-1:]
            frames = plan_samples(self.root, self.report)
            self.assertEqual([s["player"] for s in frames], [None, 0])
            self.assertEqual([s["time"] for s in frames], [.95, 1.95])

    def test_missing_player_cannot_pass(self):
        frames = plan_samples(self.root, self.report)
        with patch("verify.docker_ready", return_value=False), patch.dict("os.environ", RESEARCH_TALK_POWERPOINT=""):
            self.assertIsNone(capture_player(None, [], self.root, "auto"))
        for i in range(2):
            self.blank.save(self.root/f"video-{i}.png")
            self.blank.save(self.root/f"html-{i}.png")
        self.assertFalse(publish(self.root,self.report,frames,None,{},"test"))
        result = json.loads((self.root/"results.json").read_text())
        self.assertEqual(result["stats"]["pptx"]["checked"], 0)
        self.assertFalse((self.root/"pending.json").exists())

    def test_capture_is_never_automatic_approval(self):
        frames = plan_samples(self.root, self.report)
        (self.root/"captures").mkdir()
        for i, frame in enumerate([self.blank, self.square(50)]):
            for kind in ("video", "html", "captures/player"):
                frame.save(self.root/f"{kind}-{i}.png")
        player = dict(player="Impress",version="synthetic")
        self.assertFalse(publish(self.root,self.report,frames,player,{},"test"))
        self.report["target"] = "Impress"
        self.assertTrue(publish(self.root,self.report,frames,player,{},"test"))
        proof = json.loads((self.root/"pending.json").read_text())
        self.assertEqual(proof["player"], "Impress")
        self.assertFalse(proof["playbackChecked"])
        self.assertFalse(proof["contentChecked"])
        self.assertFalse((self.root/"release").exists())
