#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["reachy-mini[mujoco]>=1.9", "websockets>=13", "pillow>=10", "pyyaml>=6"]
# ///
"""Run the Reachy Mini elements of a studyflow.

Usage:
    studyflow run --runtime local <diagram> [--option sim] [--option auto]   # the walk, this runner performs
    plugins/reachy/local.py --participant [--sim] [--port N]      # the seat, started by the walk when a step needs the camera

A partial runner (packages/runtime-local/CONTRACT.md) for the robot's body: whatever decides for it is another pool the
diagram draws, and nothing here calls a model (SKILL.md beside this file).
"""

from __future__ import annotations

import argparse
import os
import signal
import sys
from dataclasses import dataclass, field
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Callable

import feel  # the local runtime's FEEL, packages/runtime-local/python/feel.py
import runner  # and its runner SDK
import camera  # beside this file: the camera, and the search for the screen
from robot import MiniRobot, TerminalRobot  # beside this file: the robot's body
from seat import SeatedRobot, end_study, participant_loop, seat_robot, seated_participant  # beside this file

REACHY = "https://w3id.org/studyflow/reachy"

# The schema's defaults; moddle omits an attribute whose value equals its default.
DEFAULTS: dict[str, dict[str, Any]] = {
    "robot": {"variant": "wireless", "host": "reachy-mini.local", "voice": "", "language": "", "volume": "80"},
    "interact": {"text": "", "move": "", "dataset": "pollen-robotics/reachy-mini-emotions-library", "side": "", "sound": ""},
    "goto": {"roll": "0", "pitch": "0", "yaw": "0", "x": "0", "y": "0", "z": "0",
             "leftAntenna": "0", "rightAntenna": "0", "bodyYaw": "0",
             "motionDuration": "2", "interpolation": "minjerk"},
    "lookAt": {"target": "face", "trackingWeight": "1"},
    "listen": {"timeout": "10"},
    "teleoperation": {"instructions": ""},
    "senseEvent": {"trigger": "wake_word", "wakeWord": "Hey Reachy"},
    "perceptionGateway": {"channel": "face_count"},
    "snapshot": {},
}

AUTO_SAMPLES = {"face_count": "1", "sound_angle": "1.57", "speech_detected": "1"}
AUTO_LINES = ["It went well — the second block was hard!", "goodbye"]
SEAT_PORT = 8765  # where the seat listens, on this machine


def reachy_extension(element: dict[str, Any]) -> dict[str, Any] | None:
    return next((ext for ext in element.get("extensions") or [] if ext.get("namespace") == REACHY), None)


def settings_of(ext: dict[str, Any]) -> dict[str, Any]:
    """The schema's defaults, overlaid by what the diagram says."""
    return {**DEFAULTS.get(ext["type"], {}), **(ext.get("attributes") or {})}


class Plan:
    """The `plan.json` digest the local runtime hands over."""

    def __init__(self, digest: dict[str, Any]) -> None:
        self.study: dict[str, Any] = digest.get("study") or {}
        self.elements: dict[str, dict[str, Any]] = digest.get("elements") or {}
        self.parents: dict[str, str] = {eid: el["parent"] for eid, el in self.elements.items() if el.get("parent")}
        # The names that cite one element each, which a placeholder or an expression may use.
        self.names: dict[str, str] = digest.get("names") or {}

    def property_of(self, target: str) -> tuple[str, str] | None:
        """A data edge's target that is a declared `bpmn:Property`: (its scope, its name)."""
        element = self.elements.get(target)
        if element is None or element.get("type") != "property":
            return None
        return (self.parents.get(target, ""), element.get("name") or target)

    def has_robot(self) -> bool:
        return any(reachy_extension(element) is not None for element in self.elements.values())

    def needs_camera(self) -> bool:
        """Whether a step looks through the camera: a snapshot, or a look for the screen."""
        return any(
            (ext := reachy_extension(element)) is not None
            and (ext["type"] == "snapshot" or (ext["type"] == "lookAt" and settings_of(ext)["target"] == "screen"))
            for element in self.elements.values()
        )

    def model_flow(self, element_id: str) -> str | None:
        """The message flow from the step to a pool with no process of its own, the model it asks; None without one."""
        for flow_id, flow in self.elements.items():
            attrs = flow.get("attributes") or {}
            target = self.elements.get(str(attrs.get("targetRef"))) or {}
            if (flow.get("type") == "messageFlow" and attrs.get("sourceRef") == element_id
                    and target.get("type") == "participant" and not (target.get("attributes") or {}).get("processRef")):
                return flow_id
        return None

    def robot_config(self) -> dict[str, Any]:
        for element in self.elements.values():
            ext = reachy_extension(element)
            if ext is not None and ext["type"] == "robot":
                return settings_of(ext)
        return dict(DEFAULTS["robot"])

    def robot_processes(self) -> set[str]:
        """The processes of the Robot pools: their end events are the robot's, another pool's are not."""
        return {
            str((element.get("attributes") or {}).get("processRef"))
            for element in self.elements.values()
            if element.get("type") == "participant" and reachy_extension(element) is not None
            and (element.get("attributes") or {}).get("processRef")
        }


def claimed(studyflow: Plan) -> list[str]:
    """With the robot pool's end events, which tell the seat the study is over."""
    pools = studyflow.robot_processes()
    return [
        element_id for element_id, element in studyflow.elements.items()
        if ((ext := reachy_extension(element)) is not None and ext["type"] in HANDLERS)
        or (studyflow.has_robot() and element.get("type") == "endEvent" and (not pools or element.get("parent") in pools))
    ]


def output_targets(element: dict[str, Any]) -> list[str]:
    return [binding["target"] for binding in element.get("outputs") or [] if binding.get("target")]


@dataclass
class Run:
    studyflow: Plan
    auto: bool
    robot: Any = field(default_factory=TerminalRobot)
    values: dict[str, Any] = field(default_factory=dict)
    trace: list[str] = field(default_factory=list)
    auto_lines: list[str] = field(default_factory=lambda: list(AUTO_LINES))
    scope: str = ""  # the element being performed: where `{name}` lookups start
    run_dir: Path = Path(".")
    step: runner.Step | None = None  # the hand-off: what is bound goes back through it

    @property
    def tree(self) -> dict[str, Any]:
        """The study's state tree, `state.<scope>.<property>` and `state._meta`, as the hand-off gave it."""
        return self.values.setdefault("state", {})

    def say_line(self, text: str, renderer: list[str] | None = None) -> None:
        print(f'    Reachy ▶ "{text}"')
        self.robot.speak(text, renderer)

    def ask(self, prompt: str, default: str) -> str:
        if self.auto or self.step is None:
            print(f"    {prompt} [auto: {default}]")
            return default
        return self.step.prompt(f"    {prompt} [{default}]:", default).strip() or default

    # The placeholder rule (docs/reference.qmd, "Placeholders"), from the element being performed. Unresolved, a
    # placeholder stays as written.
    def resolve(self, path: str) -> Any:
        return runner.resolve(path, self.scope, self.values, {"elements": self.studyflow.elements, "names": self.studyflow.names})

    def fill(self, text: Any) -> str:
        return runner.fill(text, self.scope, self.values, {"elements": self.studyflow.elements, "names": self.studyflow.names})

    def namespace(self) -> dict[str, Any]:
        space: dict[str, Any] = {"state": SimpleNamespace(trace=self.trace)}
        for element_id, value in self.values.items():
            space[element_id] = value
            name = self.studyflow.names.get(element_id)
            if name:
                space[name] = value
        return space

    def store(self, element: dict[str, Any], value: Any) -> None:
        self.values[element.get("id")] = value
        for binding in element.get("outputs") or []:
            target = binding.get("target")
            if not target:
                continue
            # An output edge's `transformation` narrows the result (`result.trials`), as the python runner's does.
            expression = binding.get("transformation") or ""
            bound = self.narrow(expression, value, binding.get("language")) if expression else value
            declared = self.studyflow.property_of(target)
            if declared:
                # A data edge into a declared property writes the study state: `state.<scope>.<name>`.
                scope, name = declared
                self.tree.setdefault(scope, {})[name] = bound
                if self.step:
                    self.step.write(scope, name, bound)
                print(f"    → {name}  (state of {self.studyflow.names.get(scope) or scope})")
            else:
                self.values[target] = bound
                if self.step:
                    self.step.bind(target, bound)
                print(f"    → {self.studyflow.names.get(target) or target}  (captured)")

    def narrow(self, expression: str, result: Any, language: str | None) -> Any:
        """A data edge's selection over the step's result, in FEEL, as every Studyflow expression is."""
        if language and "feel" not in language.lower():
            raise ValueError(f"a {language} expression on a data edge — every Studyflow expression is FEEL")
        return feel.evaluate(expression, {**self.namespace(), "result": result})


class Messages:
    """A step's end of its message flows (packages/runtime-local/CONTRACT.md, "Messages")."""

    def __init__(self, step: runner.Step, flow: str) -> None:
        self.step, self.flow, self.sent = step, flow, 0

    def ask(self, content: Any, timeout: float = 90.0) -> Any:
        self.sent += 1
        request = f"{self.step.id}.{self.sent}"
        answer = self.step.ask(self.flow, content, id=request, timeout=timeout)
        if answer is None:
            raise TimeoutError(f"no answer to {request} within {timeout:g}s")
        return answer.get("content")


# --- handlers: one per reachy element, keyed by the extension's local name ---

def renderer_of(element: dict[str, Any], fill: Callable[[Any], str]) -> tuple[list[str] | None, str]:
    """`shell://<command>` with its `additionalArguments` as flags (`v: Alex` → `-v Alex`), and the line its `args` give."""
    import yaml

    implementation = str((element.get("attributes") or {}).get("implementation") or "")
    if not implementation:
        return None, ""
    if not implementation.startswith("shell://"):
        raise ValueError(f"{element.get('id')}: an Interact step renders its line with a shell:// command, not {implementation}")
    arguments = yaml.safe_load(element.get("additionalArguments") or "") or {}
    renderer = [implementation[len("shell://"):].split("@")[0]]
    for key, value in arguments.items():
        if key != "args":
            renderer += [f"-{key}" if len(str(key)) == 1 else f"--{key}", *([] if value is None else [fill(value)])]
    return renderer, " ".join(str(arg) for arg in arguments.get("args") or [])


def run_interact(run: Run, element: dict[str, Any], spec: dict[str, Any]) -> Any:
    """Each part the step sets, in the schema's order: the move, the antenna, the sound, then the line."""
    if spec["move"]:
        print(f"    Reachy plays the '{spec['move']}' move")
        run.robot.gesture(str(spec["move"]), str(spec["dataset"]))
    if spec["side"]:
        side = run.fill(str(spec["side"])).strip().strip("`\"'.").lower()
        side = side if side in ("left", "right") else "both"
        print(f"    Reachy raises {'both antennas' if side == 'both' else f'the {side} antenna'}")
        run.robot.signal(side)
    if spec["sound"]:
        print(f"    Reachy plays the sound '{spec['sound']}'")
        run.robot.play_sound(str(spec["sound"]))
    renderer, line = renderer_of(element, run.fill)
    if line or spec["text"]:
        run.say_line(run.fill(line or str(spec["text"])), renderer)
    return None


def run_goto(run: Run, element: dict[str, Any], spec: dict[str, Any]) -> Any:
    print(f"    Reachy moves to pose (roll {spec['roll']}, pitch {spec['pitch']}, yaw {spec['yaw']}, "
          f"body {spec['bodyYaw']}) over {spec['motionDuration']}s ({spec['interpolation']})")
    run.robot.goto(spec)
    return None


def run_look_at(run: Run, element: dict[str, Any], spec: dict[str, Any]) -> Any:
    """For the screen, a step with a message flow to a model searches, asking it about each view; one without turns to
    where the screen was found."""
    target = str(spec["target"])
    print(f"    Reachy turns toward: {target}")
    flow = run.studyflow.model_flow(str(element.get("id"))) if target == "screen" else None
    if flow is None:
        if target == "screen":
            print("    (no message flow from this step reaches a model: turning to where the screen was, or straight ahead)")
        run.robot.look_at(target)
        return None
    found = camera.find_screen(run.robot, Messages(run.step, flow).ask, run.run_dir, "reachy/look")
    print("    " + ("found the screen" if found else "saw no screen"))
    return None


def run_snapshot(run: Run, element: dict[str, Any], spec: dict[str, Any]) -> Any:
    """One file per visit; its path in the run is the result, null without a camera."""
    element_id = str(element.get("id"))
    folder = next((uri for target in output_targets(element)
                   if (uri := str(((run.studyflow.elements.get(target) or {}).get("attributes") or {}).get("uri") or "")).endswith("/")),
                  "reachy/frames/")
    visit = ((run.tree.get("_meta") or {}).get("reached") or {}).get(element_id, 1)
    picture = f"{folder}{element_id}-{visit}.jpg"
    if not run.robot.snapshot(run.run_dir / picture):
        print("    (no camera, so no picture)")
        return None
    print(f"    Reachy takes a picture: {picture}")
    return picture


def run_listen(run: Run, element: dict[str, Any], spec: dict[str, Any]) -> Any:
    run.robot.listening()
    canned = run.auto_lines.pop(0) if run.auto and run.auto_lines else "Thanks, that was fun!"
    return run.ask(f"participant says (within {spec['timeout']}s)", canned)


def run_teleoperation(run: Run, element: dict[str, Any], spec: dict[str, Any]) -> Any:
    if spec["instructions"]:
        print(f"    operator instructions: {spec['instructions']}")
    run.ask("operator ready — press Enter", "ok")
    return None


def wait_sense(run: Run, element: dict[str, Any], spec: dict[str, Any]) -> Any:
    what = f"the wake word ('{spec['wakeWord']}')" if spec["trigger"] == "wake_word" else spec["trigger"]
    run.ask(f"waiting for {what} — press Enter to sense it", "sensed")
    run.robot.perk()
    return {"trigger": spec["trigger"]}


def sample_perception(run: Run, element: dict[str, Any], spec: dict[str, Any]) -> dict[str, Any]:
    channel = str(spec["channel"])
    raw = run.ask(f"perception sample: {channel} =", AUTO_SAMPLES.get(channel, "0"))
    try:
        value: Any = float(raw) if "." in raw else int(raw)
    except ValueError:
        value = raw
    return {channel: value}


# Every reachy element this runner claims, keyed by the extension's local name.
HANDLERS: dict[str, Callable[[Run, dict[str, Any], dict[str, Any]], Any]] = {
    "interact": run_interact,
    "goto": run_goto,
    "lookAt": run_look_at,
    "snapshot": run_snapshot,
    "listen": run_listen,
    "teleoperation": run_teleoperation,
    "senseEvent": wait_sense,
    "perceptionGateway": sample_perception,
}


# --- one hand-off ---

def perform(run: Run, element: dict[str, Any], ext: dict[str, Any]) -> Any:
    kind, spec = ext["type"], settings_of(ext)
    if kind not in HANDLERS:
        raise KeyError(f"no handler for reachy:{kind}")
    run.scope = element.get("id") or ""
    glyph = {"perceptionGateway": "◇", "senseEvent": "◐"}.get(kind, "□")
    print(f"{glyph} {element.get('name') or element.get('id')}")
    value = HANDLERS[kind](run, element, spec)
    if kind not in ("senseEvent", "perceptionGateway") and value is not None:
        run.store(element, value)
    return value


def connect(studyflow: Plan, args: argparse.Namespace, sim: bool, run_dir: Path | None) -> Any:
    """The seat when there is one or a step needs the camera, else the robot, else the terminal. With no run directory
    this is the seat's own robot, or None."""
    config = studyflow.robot_config()
    if run_dir is not None and not sim and (
        seated_participant(args.port) or (studyflow.needs_camera() and seat_robot(args, config, run_dir))
    ):
        return SeatedRobot(args.port, voice=str(config["voice"]), host=str(config["host"]))
    sim = sim or config["variant"] == "simulation"
    # The sim daemon is local; only an explicitly set host points elsewhere.
    host = str(config["host"])
    if sim and host == DEFAULTS["robot"]["host"]:
        host = "localhost"
    local_host = host in ("localhost", "127.0.0.1")
    # The sim has no camera; a Lite's camera hangs off this machine, a wireless unit streams its own. In the
    # walk a real unit only moves and speaks: the seat owns the camera.
    media = "no_media" if sim or run_dir is not None else ("default" if local_host else "webrtc")
    robot = MiniRobot(host=host, media_backend=media, sim=sim, voice=str(config["voice"]),
                     volume=int(config["volume"]) if str(config["volume"]).isdigit() else None)
    try:
        robot.connect()
    except Exception as error:  # noqa: BLE001 - no robot answers: the seat is not taken, and a run goes on as a dry run
        robot.close()
        if run_dir is None:
            # A seat with no robot in it would act for nothing; the walk must know.
            print(f"robot unavailable ({error}) — not taking the seat")
            return None
        print(f"robot unavailable ({error}) — carrying on as a dry run")
        return TerminalRobot()
    return robot


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--sim", action="store_true", help="drive a simulated robot through the reachy_mini SDK")
    parser.add_argument("--auto", action="store_true", help="answer every prompt with a canned value")
    parser.add_argument("--participant", action="store_true", help="be the seat: hold the robot and its camera, and act for the walk's hand-offs")
    parser.add_argument("--port", type=int, default=SEAT_PORT, help=f"the seat's port (default {SEAT_PORT})")
    parser.add_argument("--watch-pid", type=int, default=None, metavar="PID", help="seat: leave when this process (the walk) is gone")
    args = parser.parse_args()

    import threading

    held: dict[str, Any] = {"robot": None}
    one = threading.Lock()  # one robot: its steps go one at a time, whichever pool they are in

    def release() -> None:
        robot, held["robot"] = held["robot"], None
        if robot is not None:
            robot.close()

    def handle_stop(signum: int, frame: Any) -> None:
        # A hard stop skips every `finally`, so fold the spawned sim daemon here before leaving. The SDK's
        # teardown can retry a lost link for a long while; the port must be free for the next run sooner.
        deadline = threading.Timer(5.0, os._exit, args=(128 + signum,))
        deadline.daemon = True
        deadline.start()
        release()
        os._exit(128 + signum)

    # Registered before any daemon can exist, so even a stop mid-startup folds it.
    signal.signal(signal.SIGTERM, handle_stop)
    signal.signal(signal.SIGINT, handle_stop)

    if args.participant:
        held["robot"] = connect(Plan({}), args, args.sim, None)
        if held["robot"] is None:
            return 1
        try:
            return participant_loop(held["robot"], args.port, args.watch_pid)
        finally:
            release()

    def execute(step: runner.Step) -> Any:
        # The robot finishes a move or a line it has begun, but a step the walk stops answers at once, so the walk
        # never ends this process and the robot's link with it.
        return step.unless_cancelled(lambda: act(step))

    def act(step: runner.Step) -> Any:
        studyflow = Plan(step.plan)
        element = step.element
        with one:
            if step.cancelled:
                raise runner.Cancelled(f"{step.id} was stopped while the robot was busy")
            if element.get("type") == "endEvent":
                # The robot pool's end: the seat is dismissed, and the robot let go.
                ended = end_study(args.port)
                release()
                return ended
            ext = reachy_extension(element)
            if ext is None:
                raise KeyError(f"no reachy element {step.id!r} in the diagram")
            # `--option sim` and `--option auto` arrive as the plan's `options`.
            if held["robot"] is None:
                held["robot"] = connect(studyflow, args, args.sim or bool(step.options.get("sim")), step.run_dir)
            run = Run(studyflow, auto=args.auto or bool(step.options.get("auto")), robot=held["robot"],
                      values=step.values, run_dir=step.run_dir, step=step)
            return perform(run, element, ext)

    # The person is at the robot and the terminal: what this prints is for them, not the run log.
    return runner.serve(lambda plan: claimed(Plan(plan)), execute, close=release, terminal=True)


if __name__ == "__main__":
    code = main()
    # The SDK's websocket thread is not a daemon thread; flush and leave without joining it.
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(code)
