"""Run with Python, websocket-client and a local Windows VS Code installation."""
import json
from contextlib import closing
import os
from pathlib import Path
import subprocess
import tempfile
import time
from urllib.request import urlopen

import websocket


def wait(check):
    deadline = time.monotonic() + 40
    while time.monotonic() < deadline:
        result = check()
        if result:
            return result
        time.sleep(.2)
    raise RuntimeError(f"Timed out waiting for {check}")


def evaluate(target, expression):
    with closing(websocket.create_connection(target["webSocketDebuggerUrl"], suppress_origin=True, timeout=4)) as ws:
        ws.send(json.dumps(dict(id=1, method="Runtime.evaluate",
                                params=dict(expression=expression, returnByValue=True))))
        response = json.loads(ws.recv())
        return response.get("result", {}).get("result", {}).get("value")


def run():
    extension = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporary:
        root = Path(temporary)
        profile, project = root / "profile", root / "project"
        project.mkdir()
        model = project / "architecture.json"
        model.write_text(json.dumps(dict(version=1, name="Sidebar acceptance", modules=[
            dict(id="core", name="Core", files=["core.js", "extra.js"]),
            dict(id="ui", name="UI", files=["ui.js"], dependsOn=["core"])
        ])))
        exe = Path(os.environ["LOCALAPPDATA"]) / "Programs/Microsoft VS Code/Code.exe"
        proc = subprocess.Popen([exe, f"--user-data-dir={profile}", f"--extensions-dir={root / 'extensions'}",
                                 f"--extensionDevelopmentPath={extension}", "--disable-workspace-trust",
                                 "--skip-welcome", "--skip-release-notes", "--remote-debugging-port=0", project])
        try:
            portfile = profile / "DevToolsActivePort"
            wait(portfile.exists)
            port = portfile.read_text().splitlines()[0]

            def targets():
                with urlopen(f"http://127.0.0.1:{port}/json/list", timeout=4) as reply:
                    return json.load(reply)

            page = wait(lambda: next((t for t in targets() if "workbench.html" in t["url"]), None))
            wait(lambda: evaluate(page, """(()=>{const el=document.querySelector('.activitybar [aria-label^="Architecture Studio"]');if(el){el.click();return true}})()"""))

            def diagram(expression):
                for target in targets():
                    if target["type"] in ("iframe", "page"):
                        script = """(()=>{function find(w){try{if(w.document.querySelector('g.node'))return w;for(let i=0;i<w.frames.length;i++){const r=find(w.frames[i]);if(r)return r}}catch{} }const w=find(window);if(w){const document=w.document;return (EXPR)}})()"""
                        result = evaluate(target, script.replace("EXPR", expression))
                        if result:
                            return result

            node = """document.querySelector('g[data-id="core"]')"""

            def status(expected):
                wait(lambda: diagram(f"{node}.classList.contains('{expected}')") and
                     json.loads(model.read_text())["modules"][0].get("status") == expected)
                return diagram(f"w.getComputedStyle({node}.querySelector('rect')).fill")

            planned = status("planned")
            assert diagram("document.querySelectorAll('.edge').length") == 1
            (project / "core.js").write_text("export const sidebarAcceptance = 1;")
            partial = status("in-progress")
            assert diagram(f"({node}.dispatchEvent(new w.MouseEvent('click', {{bubbles:true}})), true)")
            wait(lambda: evaluate(page, """!!document.querySelector('.tab.active[data-resource-name="core.js"]')"""))
            (project / "extra.js").touch()
            complete = status("completed")
            assert len({planned, partial, complete}) == 3
            (project / "extra.js").unlink()
            status("in-progress")
            (project / "core.js").unlink()
            status("planned")
            print("PASS: sidebar, dependency edge, five status transitions, distinct fills and active core.js tab")
        finally:
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)
            proc.wait(timeout=15)


if __name__ == "__main__":
    run()
