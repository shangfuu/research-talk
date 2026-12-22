"""Synthetic fixtures test the gate, never actual application playback."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageDraw
from pptx import Presentation

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"skills/research-talk/scripts"))
from plan import plan
from review import digest, review


class Timing(unittest.TestCase):
    def test_measured(self):
        beats = [dict(say="先寫入", voiceSeconds=1, motion=1.2, pause=.3),
                 dict(say="Read", voiceSeconds=1.3, pause=.2)]
        script = dict(scenes=[dict(id="shared", title="Cache", beats=beats)])
        result = plan(script)
        self.assertEqual(result["manifest"]["slides"][0]["fragments"], [1.5, 3])
        self.assertNotIn("overSeconds", result)
        script.update(limitSeconds=2)
        self.assertEqual(plan(script)["overSeconds"], 1)
        script["scenes"] *= 2
        with self.assertRaises(ValueError):
            plan(script)


class Draft(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        project = self.root/"project"
        project.mkdir()
        manifest = dict(slides=[dict(sceneId="one", startTime=0, endTime=1, fragments=[.4,.9])])
        (project/"index.html").write_text('<script type="application/hyperframes-slideshow+json">'+json.dumps(manifest)+'</script>')
        self.config = self.root/"config.json"
        self.config.write_text('{"mode":"guided","target":"Impress"}')
        self.out = self.root/"out"
        self.out.mkdir()
        ppt = Presentation()
        ppt.slides.add_slide(ppt.slide_layouts[6])
        ppt.save(self.out/"deck.pptx")
        subprocess.run(["ffmpeg","-loglevel","error","-f","lavfi","-i","color=white:s=960x540:d=1",self.out/"talk.mp4"],check=True)
        self.args = self.out,project,self.config
        review(*self.args)
        self.assertFalse((self.root/"release").exists())
        self.png = self.root/"sample.png"
        Image.new("RGB",(960,540),"white").save(self.png)
        self.proof = dict(review=digest(self.out/"review.json"), player="Impress",playerVersion="synthetic",
                          notes="fixture only", playbackChecked=True, contentChecked=True)
        self.evidence = self.root/"evidence.json"

    def run_check(self):
        self.proof.update(captures=[dict(file=self.png.name,sha256=digest(self.png))])
        self.evidence.write_text(json.dumps(self.proof))
        review(*self.args, self.evidence)

    def test_mock_success(self):
        self.run_check()
        self.assertTrue((self.root/"release/deck.pptx").is_file())

    def test_wrong_box(self):
        im = Image.open(self.png)
        ImageDraw.Draw(im).rectangle((120,90,240,180),outline="red",width=7)
        im.save(self.png)
        with self.assertRaisesRegex(ValueError,"frame mismatch"):
            self.run_check()
        self.assertFalse((self.root/"release").exists())

    def test_stale_source(self):
        (self.root/"project/method.html").write_text("revised")
        with self.assertRaisesRegex(ValueError,"stale"):
            self.run_check()

    def test_wrong_player(self):
        self.proof["player"]="Keynote"
        with self.assertRaisesRegex(ValueError,"wrong player"):
            self.run_check()

    def test_missing_click(self):
        self.config.write_text('{"mode":"animated","target":"PowerPoint"}')
        with self.assertRaisesRegex(ValueError,"click mismatch"):
            review(*self.args)
