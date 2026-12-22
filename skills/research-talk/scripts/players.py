"""Report local playback candidates. Discovery is not a playback test."""
import json
import os
import platform
import shutil
import subprocess
from pathlib import Path


def discover():
    host = platform.system()
    apps = {}
    for name in ("soffice", "libreoffice"):
        if shutil.which(name):
            apps["Impress"] = shutil.which(name)
            break
    if host == "Darwin":
        for base in (Path("/Applications"), Path.home()/"Applications"):
            for key, bundle in (("PowerPoint", "Microsoft PowerPoint"), ("Impress", "LibreOffice"), ("Keynote", "Keynote")):
                path = base/(bundle+".app")
                if path.exists():
                    apps[key] = str(path)
    if host == "Windows":
        for name, exe in (("PowerPoint","POWERPNT.EXE"),("Impress","soffice.exe")):
            for hive in ("HKLM","HKCU"):
                key = hive + r"\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths" + "\\" + exe
                query = subprocess.run(["reg","query",key,"/ve"],capture_output=True,text=True,errors="replace")
                if query.returncode == 0 and "REG_SZ" in query.stdout:
                    apps[name] = query.stdout.split("REG_SZ",1)[1].strip()
        for var in ("ProgramFiles","ProgramFiles(x86)"):
            if var in os.environ:
                for path in (Path(os.environ[var])/"Microsoft Office").glob("**/POWERPNT.EXE"):
                    apps["PowerPoint"] = str(path)
    return dict(host=host, candidates=apps)


if __name__ == "__main__":
    print(json.dumps(discover(), ensure_ascii=False, indent=2))
