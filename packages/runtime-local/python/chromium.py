"""A Chromium of its own for a page a runner serves, for a plugin whose tool runs in a browser.

Without a Chromium the page opens in a tab of the default browser, which the runner cannot close.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import webbrowser
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from typing import Any, Callable

# Best first; packages/desktop/window.ts reads the same list. A macOS app by its path, a Linux command on PATH.
_NAMED = json.loads(Path(__file__).with_name("chromium.json").read_text(encoding="utf-8"))
APPS = (*(f"/Applications/{app}.app/Contents/MacOS/{app}" for app in _NAMED["darwin"]), *_NAMED["linux"])
# Chrome throttles a window it takes to be unseen (occluded, on another Space) or a page in the background to 1 fps and
# slows its timers, which stretches every timed phase of a task to a second of wall clock; these keep it at full speed.
UNTHROTTLED = ("--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding",
               "--disable-background-timer-throttling")


def find() -> str | None:
    """By path or on PATH; None without one."""
    return next((app for app in APPS if Path(app).is_file() or shutil.which(app)), None)


def open_page(url: str, argv: Callable[[str, str], list[str]], stderr: str | None = None) -> subprocess.Popen | None:
    """The page in the Chromium `find` gives, `argv(binary, profile)` its command line, with a throwaway profile that
    keeps its stderr as the file `stderr` when named; without one, in a tab of the default browser."""
    binary = find()
    if binary is None:
        webbrowser.open(url)
        return None
    profile = tempfile.mkdtemp(prefix="studyflow-stage-")
    # noqa: S603 below: a browser found here, opening a page this runner serves.
    if stderr is None:
        return subprocess.Popen(argv(binary, profile), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)  # noqa: S603
    with open(Path(profile) / stderr, "wb") as err:
        return subprocess.Popen(argv(binary, profile), stdout=subprocess.DEVNULL, stderr=err)  # noqa: S603


class PageHandler(BaseHTTPRequestHandler):
    """The handler of a page a runner serves: no access log, as the terminal is for the run, and `reply`."""

    def log_message(self, *_: Any) -> None:
        pass

    def reply(self, status: int, body: bytes = b"", content_type: str = "text/plain") -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def profile_of(browser: subprocess.Popen) -> str:
    """The throwaway profile a Chromium was started with (`--user-data-dir=`)."""
    return next(arg.split("=", 1)[1] for arg in browser.args if str(arg).startswith("--user-data-dir="))


def close(server: Any, browser: subprocess.Popen | None) -> None:
    """Also throws the browser's profile away."""
    if browser is not None:
        browser.terminate()
    server.shutdown()
    if browser is None:
        return
    try:
        browser.wait(timeout=5)
    except subprocess.TimeoutExpired:
        browser.kill()
    shutil.rmtree(profile_of(browser), ignore_errors=True)
