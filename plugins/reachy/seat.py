"""The seat, for `local.py` beside this file: one process holds the robot and its camera, since the daemon serves one
media client."""

from __future__ import annotations

import argparse
import json
import os
import signal
import sys
import time
from pathlib import Path
from typing import Any

import camera  # beside this file


ACTIONS = ("speak", "gesture", "goto", "play_sound", "look_at", "aim", "snapshot", "listening", "perk", "signal")


class SeatedRobot:
    """The walk's actions travel over the seat's socket, and the seat performs them."""

    label = "seated participant"

    def __init__(self, port: int, voice: str = "", host: str = "") -> None:
        self.port = port
        self.voice = voice
        self.host = host  # the robot's, for the remembered gaze

    def act(self, kind: str, **spec: Any) -> dict[str, Any]:
        import asyncio

        import websockets

        async def send() -> dict[str, Any]:
            async with websockets.connect(f"ws://localhost:{self.port}", open_timeout=3) as socket:
                await socket.send(json.dumps({"type": "act", "kind": kind, "voice": self.voice, **spec}))
                return json.loads(await asyncio.wait_for(socket.recv(), timeout=180))

        try:
            reply = asyncio.run(send())
        except Exception as error:  # noqa: BLE001 - whatever kept the seat from answering fails the step
            raise RuntimeError(f"the seated robot could not {kind}: {error}") from error
        if reply.get("type") == "failed":
            raise RuntimeError(f"the seated robot could not {kind}: {reply.get('error')}")
        return reply

    def speak(self, text: str, renderer: list[str] | None = None) -> None:
        self.act("speak", text=text, renderer=renderer)

    def gesture(self, move: str, dataset: str | None = None) -> None:
        self.act("gesture", move=move, dataset=dataset)

    def goto(self, spec: dict[str, Any]) -> None:
        self.act("goto", spec=spec)

    def play_sound(self, file: str) -> None:
        self.act("play_sound", file=file)

    def look_at(self, target: str) -> None:
        self.act("look_at", target=target)

    def aim(self, gaze: dict[str, float], remember: bool = False) -> None:
        self.act("aim", gaze={"yaw": float(gaze["yaw"]), "pitch": float(gaze["pitch"])}, remember=remember)

    def snapshot(self, path: Path, width: int | None = None, fresh: bool = False) -> bool:
        return bool(self.act("snapshot", path=str(path), width=width, fresh=fresh).get("saved"))

    def signal(self, side: str) -> None:
        self.act("signal", side=side)

    def listening(self) -> None:
        self.act("listening")

    def perk(self) -> None:
        self.act("perk")

    def close(self) -> None:
        pass


def seat_robot(args: argparse.Namespace, config: dict[str, Any], run_dir: Path) -> bool:
    """Waits until the seat answers; it leaves when the walk's process is gone, or at the study's end event."""
    import subprocess

    run_dir.mkdir(parents=True, exist_ok=True)
    argv = [sys.executable, str(Path(__file__).with_name("local.py").resolve()), "--participant", "--port", str(args.port)]
    if os.environ.get("STUDYFLOW_RUN_PID"):  # the walk's pid (this process's parent is only its launcher)
        argv += ["--watch-pid", os.environ["STUDYFLOW_RUN_PID"]]
    if config["variant"] == "simulation":
        argv.append("--sim")
    log = (run_dir / "participant.log").open("ab")
    seat = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)  # noqa: S603
    print("    seating the robot: connecting and opening the camera "
          "(20 s warm, up to 3 min the first time; its log: participant.log in the run)")
    for tick in range(90):
        if seated_participant(args.port):
            return True
        if seat.poll() is not None:
            print(f"    (the seat exited with code {seat.returncode} — see participant.log in the run)")
            return False
        if tick and tick % 5 == 0:
            print(f"    still seating the robot ({tick * 2}s)")
        time.sleep(2)
    print("    (the seat did not come up)")
    return False


def seated_participant(port: int) -> bool:
    """Whether a seat answers on the port."""
    import asyncio

    import websockets

    async def probe() -> None:
        async with websockets.connect(f"ws://localhost:{port}", open_timeout=2):
            pass

    try:
        asyncio.run(probe())
        return True
    except Exception:  # noqa: BLE001 - whatever answers there, it is no seat
        return False


def end_study(port: int) -> str:
    """Tell the seat the study is over, so it leaves and folds whatever it started."""
    import asyncio

    import websockets

    async def send() -> None:
        async with websockets.connect(f"ws://localhost:{port}", open_timeout=3) as socket:
            await socket.send(json.dumps({"type": "end"}))

    try:
        asyncio.run(send())
    except Exception as error:  # noqa: BLE001 - a study that seated no one has no one to dismiss
        print(f"    (no seat on port {port} to dismiss: {error})")
        return "no participant seated"
    print("    the seat was told the study is over")
    return "participant dismissed"


def participant_loop(robot: Any, port: int, watch_pid: int | None = None) -> int:
    """Serve the walk's actions until the study ends or Ctrl-C."""
    import asyncio

    import websockets

    sys.stdout.reconfigure(line_buffering=True)  # lines stream even when piped
    if camera.has_camera(robot):
        import threading

        threading.Thread(target=camera.read_stream, args=(robot,), daemon=True).start()
    seat = asyncio.Lock()  # one action at a time: the robot has one body and one camera
    over: asyncio.Future[None] | None = None

    async def act(message: dict[str, Any]) -> dict[str, Any]:
        """One of `ACTIONS`, called with the arguments `SeatedRobot` names."""
        kind = message["kind"]
        arguments = {key: value for key, value in message.items() if key not in ("type", "kind", "voice")}
        if kind == "speak":
            robot.voice = message.get("voice") or ""
        if kind == "snapshot":
            arguments["path"] = Path(str(arguments["path"]))
        done = await asyncio.to_thread(getattr(robot, kind), **arguments)
        return {"type": "acted", "saved": done} if kind == "snapshot" else {"type": "acted"}

    async def handle(socket: Any) -> None:
        async for raw in socket:
            try:
                message = json.loads(raw)
            except ValueError:
                continue
            if message.get("type") == "act" and message.get("kind") in ACTIONS:
                async with seat:
                    try:
                        reply = await act(message)
                    except Exception as error:  # noqa: BLE001 - handed back, so the step that asked fails with it
                        print(f"    ({message['kind']} failed: {error})")
                        reply = {"type": "failed", "error": f"{type(error).__name__}: {error}"}
                    await socket.send(json.dumps(reply))
            elif message.get("type") == "end":
                print("● the study is over — leaving the seat")
                if over is not None and not over.done():
                    over.set_result(None)

    async def serve() -> None:
        nonlocal over
        over = asyncio.get_running_loop().create_future()
        async with websockets.serve(handle, "localhost", port):
            print(f"Reachy seat ({robot.label}) — on ws://localhost:{port}, Ctrl-C to leave")
            if watch_pid:
                # From the start, and a hard stop: an interrupted walk must not leave this seat driving the robot
                # and holding the port for the next run.
                async def follow_the_walk() -> None:
                    while True:
                        await asyncio.sleep(3)
                        try:
                            os.kill(watch_pid, 0)
                        except OSError:
                            print("● the walk is gone — leaving the seat")
                            os.kill(os.getpid(), signal.SIGTERM)  # handle_stop folds the robot and exits

                asyncio.ensure_future(follow_the_walk())
            await over

    asyncio.run(serve())
    return 0
