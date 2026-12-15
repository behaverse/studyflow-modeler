"""Reachy's camera, and the search for the task screen through it, for `local.py` beside this file."""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any, Callable


def has_camera(robot: Any) -> bool:
    return getattr(robot, "media_backend", "no_media") != "no_media"


LATEST_FRAME: tuple[float, Any] = (0.0, None)  # when (monotonic) the stream reader last saw a frame, and the frame


def read_stream(robot: Any) -> None:
    """The one reader: the SDK's sink keeps one frame and each pull empties it, so everyone reads LATEST_FRAME. Reading
    without pause also keeps the WebRTC feed alive."""
    global LATEST_FRAME
    quiet_since, said_quiet = 0.0, False
    while getattr(robot, "mini", None) is not None:
        try:
            frame = robot.mini.media.get_frame()
        except Exception:  # noqa: BLE001 - a stream that stalls is read again
            frame = None
        now = time.monotonic()
        if frame is not None:
            if quiet_since and now - quiet_since > 5.0:
                print(f"    (the camera stream is back after {now - quiet_since:.0f} s)")
            LATEST_FRAME = (now, frame)
            quiet_since = 0.0
        elif not quiet_since:
            quiet_since = now
        elif now - quiet_since > 5.0 and not said_quiet:
            print("    (the camera stream has gone quiet)")
        said_quiet = bool(quiet_since) and now - quiet_since > 5.0
        time.sleep(0.05)


def camera_frame(robot: Any, wait: float = 4.0, after: float = 0.0) -> Any:
    """Under a second old and seen after `after`. None without a camera; no frame within `wait` seconds is an error."""
    if not has_camera(robot):
        return None
    deadline = time.monotonic() + wait  # ponytail: covers the stream's warm-up after connecting; shorten if trials feel slow
    while True:
        seen, frame = LATEST_FRAME
        if frame is not None and seen >= after and time.monotonic() - seen < 1.0:
            return frame
        if time.monotonic() >= deadline:
            raise RuntimeError("the camera gave no frame")
        time.sleep(0.05)


def save_jpeg(frame: Any, path: Path, width: int | None = None) -> None:
    from PIL import Image

    image = Image.fromarray(frame[:, :, ::-1])  # BGR → RGB
    if width and image.width > width:
        image = image.resize((width, round(image.height * width / image.width)))
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, format="JPEG", quality=85)


def parse_screen_reply(reply: str) -> tuple[int, int] | None:
    """(dx, dy) in {-1, 0, 1}, x right and y down, or None when the model sees no screen. Small vision models name the
    third of the image holding a screen reliably, and little else, so that is all they are asked."""
    lines = {k.strip().lower(): v.strip().lower() for k, _, v in (line.partition(":") for line in reply.splitlines()) if v}
    if not lines.get("screen", "").startswith("yes"):
        return None
    dx = -1 if "left" in lines.get("horizontal", "") else 1 if "right" in lines.get("horizontal", "") else 0
    dy = -1 if "top" in lines.get("vertical", "") else 1 if "bottom" in lines.get("vertical", "") else 0
    return (dx, dy)


def screen_is_centred(where: tuple[int, int]) -> bool:
    return where == (0, 0)


# The question a `screen` look asks the model about each view: the look parses the reply, so the question is the step's own.
SCREEN_QUESTION = (
    "Is a computer monitor, laptop screen, or TV visible in this image? If so, which third of the image "
    "contains the centre of the monitor, horizontally (left, middle, or right) and vertically (top, middle, "
    "or bottom)?\n"
    "Reply with exactly three lines:\n"
    "Screen: yes or no\n"
    "Horizontal: left, middle, or right\n"
    "Vertical: top, middle, or bottom"
)
SEARCH_STEP_DEG = (20.0, 12.0)  # ponytail: one nudge of yaw and pitch per look, a third of the frame or so; halve it if the head overshoots a small far screen
SEARCH_PITCH_DEG = -10.0  # ponytail: a desk robot looks up at a monitor; tune to the robot's perch (negative is up)
LAST_GAZE: dict[str, float] | None = None  # in the seat: where the screen was found this run, where moves come back to
GAZE_FILE = Path.home() / ".studyflow" / "reachy" / "gaze.json"  # where the screen was found, per robot host, and when
STREAM_LAG_S = 0.3  # ponytail: WebRTC delay between the head settling and the frame showing it; raise if search frames smear
RELOOK_S = 30.0  # ponytail: a look this soon after a find only turns back to it; lower if the screen or the robot gets moved mid-study
SCREEN_SWEEP_DEG = (0, 45, -45, 90, -90, 135, -135, 180)  # ponytail: fixed body-yaw sweep; a finer or head-pitch sweep if screens sit high or low


def recall_gaze(robot: Any) -> dict[str, float] | None:
    try:
        return json.loads(GAZE_FILE.read_text()).get(str(getattr(robot, "host", ""))) or None
    except (OSError, ValueError):
        return None


def remember_gaze(robot: Any, gaze: dict[str, float]) -> None:
    try:
        known = json.loads(GAZE_FILE.read_text()) if GAZE_FILE.exists() else {}
    except (OSError, ValueError):
        known = {}
    GAZE_FILE.parent.mkdir(parents=True, exist_ok=True)
    GAZE_FILE.write_text(json.dumps({**known, str(getattr(robot, "host", "")): {**gaze, "at": time.time()}}))


def restore_gaze(robot: Any) -> None:
    """Back to where the screen was found this run, if it was: every move and pose leaves the head at rest."""
    if LAST_GAZE and getattr(robot, "mini", None) is not None:
        robot.aim(LAST_GAZE)


class NoCamera(Exception):
    """A robot with no camera to search with: a simulated one, a dry run."""


def find_screen(robot: Any, ask: Callable[[Any], Any], run_dir: Path, looks: str) -> bool:
    """Turns until the model the step asks sees the screen, then centres on it; failing that, turns to where it was last
    found, else ahead."""
    known = recall_gaze(robot)
    if known and time.time() - float(known.get("at") or 0) < RELOOK_S:
        robot.aim(known, remember=True)  # just found: a look right after another only turns back to it
        return True
    views = 0

    def glance(gaze: dict[str, float]) -> tuple[int, int] | None:
        """Where the screen sits in the view from `gaze`, as thirds; None when no screen is in view."""
        nonlocal views
        robot.aim(gaze)
        views += 1
        view = f"{looks}/view-{views}.jpg"
        if not robot.snapshot(run_dir / view, width=640, fresh=True):  # which third holds the screen needs no more
            raise NoCamera
        return parse_screen_reply(str(ask({"Question": SCREEN_QUESTION, "View": view}) or ""))

    try:
        for start in ([known] if known else []) + [{"yaw": float(yaw), "pitch": SEARCH_PITCH_DEG} for yaw in SCREEN_SWEEP_DEG]:
            gaze = {"yaw": float(start["yaw"]), "pitch": float(start["pitch"])}
            where = glance(gaze)
            if where is None:
                continue
            # Nudge toward the screen and look again (yaw left and pitch up are positive and negative degrees).
            for _ in range(8):
                if screen_is_centred(where):
                    break
                gaze["yaw"] -= where[0] * SEARCH_STEP_DEG[0]
                gaze["pitch"] += where[1] * SEARCH_STEP_DEG[1]
                where = glance(gaze) or where
            print(f"    found the screen: yaw {gaze['yaw']:+.0f}°, pitch {gaze['pitch']:+.0f}°")
            robot.aim(gaze, remember=True)
            remember_gaze(robot, gaze)
            return True
        print("    no screen in sight after a full turn")
    except NoCamera:
        print("    (no camera to look for the screen with)")
    robot.aim(known or {"yaw": 0.0, "pitch": SEARCH_PITCH_DEG}, remember=bool(known))
    return bool(known)
