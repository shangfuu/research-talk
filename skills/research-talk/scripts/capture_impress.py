"""Run inside an isolated Xvfb session with python3-uno. Do not use a shared display."""
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import uno
from PIL import ImageGrab, ImageChops
from com.sun.star.beans import PropertyValue


def prop(name, value):
    p = PropertyValue()
    p.Name, p.Value = name, value
    return p


def wait_for(get, timeout=20):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        value = get()
        if value:
            return value
        time.sleep(.1)
    raise TimeoutError("Impress did not reach the requested state")


def settle(delay):
    time.sleep(delay)
    last = ImageGrab.grab()
    for _ in range(40):
        time.sleep(.15)
        frame = ImageGrab.grab()
        if ImageChops.difference(last, frame).getbbox() is None:
            return frame
        last = frame
    raise TimeoutError("Slide still moving after the wait window")


def capture(deck, plan, dest):
    local = uno.getComponentContext()
    resolver = local.ServiceManager.createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver", local)
    pipe = "pipe,name=talk" + str(os.getpid())
    def connect():
        try:
            return resolver.resolve("uno:" + pipe + ";urp;StarOffice.ComponentContext")
        except Exception:
            return None

    with tempfile.TemporaryDirectory() as profile:
        proc = subprocess.Popen(["soffice", "-env:UserInstallation=" + Path(profile).as_uri(),
                                 "--accept=" + pipe + ";urp;", "--norestore", "--nofirststartwizard",
                                 "--nodefault", "--nolockcheck"])
        try:
            ctx = wait_for(connect)
            desktop = ctx.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", ctx)
            doc = desktop.loadComponentFromURL(deck.resolve().as_uri(), "_blank", 0,
                (prop("ReadOnly", True), prop("MacroExecutionMode", 0), prop("UpdateDocMode", 0)))
            pres = doc.getPresentation()
            pres.IsFullScreen = True
            pres.IsAutomatic = False
            pres.IsEndless = False
            pres.start()
            ctl = wait_for(pres.getController)
            subprocess.run(["xdotool", "mousemove", "1919", "1079"], check=True)
            subprocess.run(["xdotool", "search", "--sync", "--onlyvisible", "--name", "Presenting:", "windowraise", "windowfocus"], timeout=15, check=True)
            time.sleep(1)
            ctl.resume()
            time.sleep(1)
            for i, item in enumerate(plan):
                page = item["page"] - 1
                if i and plan[i - 1]["page"] == item["page"]:
                    ctl.gotoNextEffect()
                elif i:
                    ctl.gotoSlideIndex(page)
                wait_for(lambda: ctl.getCurrentSlideIndex() == page, 5)
                frame = settle(item.get("wait", .65))
                if ctl.getCurrentSlideIndex() != page:
                    raise ValueError("Unexpected page advance")
                if not frame.getbbox() or ctl.isPaused():
                    raise ValueError("Blank or paused player")
                if subprocess.check_output(["xdotool", "getactivewindow", "getwindowname"]).strip() != b"Presenting: deck":
                    raise ValueError("Presentation lost focus")
                frame.save(dest / f"player-{i}.png", compress_level=2)
                print(i, page + 1, item["step"], flush=True)
            pres.end()
            doc.close(True)
            desktop.terminate()
        finally:
            proc.terminate()
            proc.wait(timeout=10)
    version = subprocess.check_output(["soffice", "--version"], text=True).strip()
    (dest / "player.json").write_text(json.dumps(dict(player="Impress", version=version)))


if __name__ == "__main__":
    deck, plan, dest = map(Path, sys.argv[1:])
    capture(deck, json.loads(plan.read_text()), dest)
