"""Reachy's body, for `local.py` beside this file; the terminal robot only narrates."""

from __future__ import annotations

import json
import math
import shutil
import sys
import time
from pathlib import Path
from typing import Any

import camera  # beside this file


class TerminalRobot:
    label = "dry run"
    host = ""

    def speak(self, text: str, renderer: list[str] | None = None) -> None: ...
    def gesture(self, move: str, dataset: str | None = None) -> None: ...
    def goto(self, spec: dict[str, Any]) -> None: ...
    def play_sound(self, file: str) -> None: ...
    def look_at(self, target: str) -> None: ...
    def aim(self, gaze: dict[str, float], remember: bool = False) -> None: ...
    def signal(self, side: str) -> None: ...
    def listening(self) -> None: ...
    def perk(self) -> None: ...
    def snapshot(self, path: Path, width: int | None = None, fresh: bool = False) -> bool: return False
    def close(self) -> None: ...


# The SDK's official recorded-move library, played through `play_move`.
EMOTIONS_LIBRARY = "pollen-robotics/reachy-mini-emotions-library"


class MiniRobot:
    """Drives a Reachy Mini through the `reachy_mini` SDK: a MuJoCo sim, or a real unit whose daemon answers on the
    host."""

    def __init__(self, host: str, media_backend: str = "no_media", sim: bool | None = None, voice: str = "",
                 volume: int | None = None) -> None:
        self.host = host
        self.media_backend = media_backend
        self.sim = media_backend == "no_media" if sim is None else sim
        self.voice = voice
        self.volume = volume  # the Robot pool's `volume`; None leaves the unit as it is
        self.label = "simulation" if self.sim else "robot"
        self.mini: Any = None
        self._pose: Any = None
        self._moves: Any = None
        self._daemon: Any = None

    def connect(self) -> None:
        from reachy_mini import ReachyMini  # imported lazily so dry runs never pay for it
        from reachy_mini.utils import create_head_pose

        self._pose = create_head_pose
        self._ensure_daemon(self.host)
        if not self.sim and self.volume is not None:
            self._set_volume(self.volume)
        local_only = self.host in ("localhost", "127.0.0.1")
        # Straight to the unit named in the diagram: "auto" would go through a Reachy Mini Control app's
        # localhost proxy when one is open, and lose the link when it does.
        self.mini = ReachyMini(
            host=self.host,
            connection_mode="localhost_only" if local_only else "network",
            media_backend=self.media_backend,
            log_level="WARNING",
        )

    def _ensure_daemon(self, host: str) -> None:
        import shutil
        import subprocess
        import time
        import urllib.request

        last_error: list[BaseException] = []

        def up() -> bool:
            try:
                urllib.request.urlopen(f"http://{host}:8000/", timeout=5)
                return True
            except OSError as error:
                last_error[:] = [error]
                return False

        if up():
            self._ensure_backend(host)
            return
        if host not in ("localhost", "127.0.0.1"):
            raise ConnectionError(f"no Reachy daemon answers on {host}:8000 ({last_error[0]!r})")
        print("    starting a headless sim daemon…")
        daemon = shutil.which("reachy-mini-daemon") or str(Path(sys.executable).with_name("reachy-mini-daemon"))
        # Held on self from the moment it exists, so a hard stop can always fold it.
        self._daemon = subprocess.Popen(
            [daemon, "--sim", "--headless", "--no-media", "--log-level", "WARNING"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        deadline = time.monotonic() + 120
        while time.monotonic() < deadline:
            if up():
                time.sleep(2)  # let the backend finish waking the robot
                return
            if self._daemon.poll() is not None:
                raise ConnectionError("the sim daemon exited during startup")
            time.sleep(0.5)
        self.close()
        raise ConnectionError("timed out waiting for the sim daemon")

    def _ensure_backend(self, host: str) -> None:
        """A daemon that answers may have its backend stopped, so the SDK never connects: start it and wait."""
        import urllib.request

        def status() -> dict[str, Any]:
            with urllib.request.urlopen(f"http://{host}:8000/api/daemon/status", timeout=5) as response:
                return json.load(response)

        try:
            state = status().get("state")
        except Exception:  # noqa: BLE001 - not a daemon that reports; the SDK will say what is wrong
            return
        if state == "running":
            return
        print(f"    the robot's backend is {state or 'stopped'}: starting it…")
        if state != "starting":
            urllib.request.urlopen(urllib.request.Request(
                f"http://{host}:8000/api/daemon/start?wake_up=true", method="POST"), timeout=30)
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            current = status()
            if current.get("state") == "running":
                time.sleep(1)  # let the state stream start
                return
            if current.get("error"):
                raise ConnectionError(f"the robot's backend failed to start: {current['error']}")
            time.sleep(2)
        raise ConnectionError("timed out waiting for the robot's backend to start")

    def _go(self, head: dict | None, antennas: list[float] | None, duration: float, body_yaw: float | None) -> None:
        self.mini.goto_target(
            head=self._pose(**head) if head is not None else None,
            antennas=antennas,
            duration=duration,
            body_yaw=body_yaw,
        )

    def _act(self, steps: list[tuple[dict | None, list[float] | None, float, float | None]]) -> None:
        for head, antennas, duration, body_yaw in steps:
            self._go(head, antennas, duration, body_yaw)

    def speak(self, text: str, renderer: list[str] | None = None) -> None:
        # The antennas tap while the line prints; a real unit also says it, through its own speaker.
        self._act([(None, [0.25, -0.25], 0.15, None), (None, [0.0, 0.0], 0.15, None)])
        if not self.sim:
            self._say(text, renderer)

    def _say(self, text: str, renderer: list[str] | None = None) -> float:
        """Rendered here by `say`, or a `shell://` command that takes `-o <wav>` as `say` does, and played on the unit;
        how long it lasts."""
        import hashlib
        import subprocess
        import tempfile

        command, *flags = renderer or ["say"]
        if shutil.which(command) is None:
            # ponytail: macOS TTS only; a robot-side TTS app would replace this
            raise RuntimeError(f"no `{command}` on this machine to render the line")
        if self.voice and "-v" not in flags:
            flags += ["-v", self.voice]
        name = f"studyflow-{hashlib.sha1(json.dumps([command, flags, text]).encode()).hexdigest()[:12]}.wav"
        path = Path(tempfile.gettempdir()) / name
        if not path.exists():
            subprocess.run(  # noqa: S603 - the study's own line
                [command, "-o", str(path), "--data-format=LEI16@22050", *flags, text],
                check=True, capture_output=True,
            )
        seconds = self._play_file(path)
        time.sleep(seconds + 0.3)
        return seconds

    _uploaded: set[str] = set()

    def _play_file(self, path: Path) -> float:
        """Upload a sound file to the daemon (once per name) and play it on the unit's speaker; its length in seconds."""
        import urllib.request
        import wave

        name = path.name
        if name not in self._uploaded:
            boundary = "studyflow-sound"
            body = (
                f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{name}\"\r\n"
                "Content-Type: application/octet-stream\r\n\r\n"
            ).encode() + path.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
            urllib.request.urlopen(urllib.request.Request(
                f"http://{self.host}:8000/api/media/sounds/upload", data=body, method="POST",
                headers={"content-type": f"multipart/form-data; boundary={boundary}"},
            ), timeout=15)
            self._uploaded.add(name)
        self._post("/api/media/play_sound", {"file": name})
        try:
            with wave.open(str(path)) as audio:
                return audio.getnframes() / audio.getframerate()
        except (wave.Error, EOFError):
            return 0.0  # no WAV header to read a length from

    def gesture(self, move: str, dataset: str | None = None) -> None:
        if move in ("wake_up", "goto_sleep"):
            # Built-in moves live behind their own daemon endpoints, not a dataset.
            self._post(f"/api/move/play/{move}")
            return
        dataset = dataset or EMOTIONS_LIBRARY
        if self._moves is None:
            self._moves = {}
        if dataset not in self._moves:
            from reachy_mini.motion.recorded_move import RecordedMoves
            self._moves[dataset] = RecordedMoves(dataset)
        recorded = self._moves[dataset].get(move)
        if not self.sim and recorded.sound_path is not None:
            # The library's sidecar sound, through the unit's own speaker (the client's player is host-side).
            self._play_file(Path(recorded.sound_path))
        self.mini.play_move(recorded, initial_goto_duration=1.0, sound=False)
        camera.restore_gaze(self)  # a recorded move starts and ends at rest: back to the screen

    def _set_volume(self, volume: int) -> None:
        """The unit's speaker at the pool's `volume`; only when it differs, as setting it plays a test sound."""
        import urllib.request

        try:
            with urllib.request.urlopen(f"http://{self.host}:8000/api/volume/current", timeout=5) as response:
                current = json.load(response).get("volume")
            if current != volume:
                self._post("/api/volume/set", {"volume": volume})
                print(f"    the unit's volume goes from {current} to {volume}")
        except Exception as error:  # noqa: BLE001 - a setting, not a step: the unit stays as loud as it was
            print(f"    (could not set the volume: {error})")

    def _post(self, path: str, body: dict[str, Any] | None = None) -> None:
        import urllib.request
        urllib.request.urlopen(
            urllib.request.Request(
                f"http://{self.host}:8000{path}",
                data=json.dumps(body).encode() if body is not None else None,
                headers={"content-type": "application/json"}, method="POST",
            ),
            timeout=10,
        )

    def goto(self, spec: dict[str, Any]) -> None:
        # The daemon's goto speaks radians and meters, as the schema does.
        duration = float(spec["motionDuration"])
        self._post("/api/move/goto", {
            "head_pose": {k: float(spec[k]) for k in ("x", "y", "z", "roll", "pitch", "yaw")},
            "antennas": [float(spec["leftAntenna"]), float(spec["rightAntenna"])],
            "body_yaw": float(spec["bodyYaw"]),
            "duration": duration,
            "interpolation": spec["interpolation"],
        })
        time.sleep(duration)  # goto returns a move uuid immediately; wait it out
        camera.restore_gaze(self)

    def play_sound(self, file: str) -> None:
        self._post("/api/media/play_sound", {"file": file})

    def look_at(self, target: str) -> None:
        """The screen is where a search last found it, else straight ahead and a little up."""
        if target == "screen":
            self.aim(camera.LAST_GAZE or camera.recall_gaze(self) or {"yaw": 0.0, "pitch": camera.SEARCH_PITCH_DEG})
        elif target == "face":
            self.mini.look_at_world(0.4, 0.0, 0.15, duration=0.7)
        elif target == "sound":
            self._act([({"yaw": 20}, None, 0.5, None), ({"yaw": -20}, None, 0.7, None), ({}, None, 0.5, None)])
        else:
            self._act([({}, [0.0, 0.0], 0.6, None)])

    def aim(self, gaze: dict[str, float], remember: bool = False) -> None:
        """Degrees. The daemon holds the head pose in the world frame, so the base follows the gaze; `remember` makes it
        where later moves come back to."""
        if remember:
            camera.LAST_GAZE = {"yaw": float(gaze["yaw"]), "pitch": float(gaze["pitch"])}
        self._act([({"yaw": gaze["yaw"], "pitch": gaze["pitch"]}, None, 1.0, math.radians(gaze["yaw"]))])

    def snapshot(self, path: Path, width: int | None = None, fresh: bool = False) -> bool:
        """`fresh` waits for a frame from after the head settled. False without a camera; one that gives no frame is an
        error."""
        frame = camera.camera_frame(self, after=time.monotonic() + camera.STREAM_LAG_S if fresh else 0.0)
        if frame is None:
            return False
        camera.save_jpeg(frame, path, width)
        return True

    def signal(self, side: str) -> None:
        """Outward: left for the left option, right for the right, both otherwise (the SDK orders them [right, left])."""
        out = {"left": [0.0, 1.0], "right": [-1.0, 0.0]}.get(side, [-1.0, 1.0])  # ponytail: signs measured on this unit; flip if yours folds the other way
        self._act([(None, out, 0.25, None), (None, out, 0.35, None), (None, [0.0, 0.0], 0.3, None)])

    def listening(self) -> None:
        self._act([({"roll": 8}, None, 0.4, None)])

    def perk(self) -> None:
        # Both antennas draw inward when a trial starts: the robot is thinking.
        self._act([(None, [0.6, -0.6], 0.15, None), (None, [0.15, -0.15], 0.2, None)])

    def close(self) -> None:
        if self.mini is not None:
            try:
                self._act([({}, [0.0, 0.0], 0.5, None)])
            except Exception:  # noqa: BLE001 - a robot that is already gone has no pose to rest in
                pass
            mini, self.mini = self.mini, None  # the stream reader stops before the camera goes
            try:
                mini.__exit__(None, None, None)  # the SDK's only public teardown path
            except Exception:  # noqa: BLE001 - leaving must not fail
                pass
        # Only the daemon this run spawned; one that was already serving stays.
        if self._daemon is not None:
            self._daemon.terminate()
            self._daemon = None
