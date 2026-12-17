"""The Unity build's runner: its own settings, its WebGL build served to a browser window per task, and its records."""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import shutil
import subprocess
import threading
import time
from http.server import ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import unquote

import chromium  # the SDK's Chromium, for the stage
from exchange import Exchange, exchange_of, open_records, record_context  # the SDK's message flows and records
from runner import Cancelled, Step  # the runner SDK
from task import STRUCTURES, Trials, answer_of, answered_by, behaverse_extension, block_counts, tally  # beside this file

BUILD_MOUNT = "/assessment-unity"
# Who answers a task is the drawing's to say, never `Bot:`'s (the browser runner's types.ts `WHO_ANSWERS_KEYS`).
WHO_ANSWERS_KEYS = ("ResponseSource", "LLM", "Prompt")
MIME = {".wasm": "application/wasm", ".data": "application/octet-stream", ".unityweb": "application/octet-stream",
        ".js": "application/javascript", ".json": "application/json"}


# The settings a study writes under BDM's names: the build's own name for each, and the instruments it applies it to. The
# browser runner reads the same table, and `run_seed` is the third, the running timeline's `Seed`.
SETTINGS = json.loads(Path(__file__).with_name("unity.json").read_text(encoding="utf-8"))
SHARED_NAMES = {setting["unity"]: name for name, setting in SETTINGS.items()}


def game_config(element_id: str, instrument: str, timeline: str, parameters: dict[str, Any], outside: bool) -> dict[str, Any]:
    """The Parameters in the build's own names, as the browser runner's unitySettings.ts writes them. A setting the
    build would not apply is refused, never ignored; `outside`: the answers come from outside the build."""
    def refused(why: str) -> ValueError:
        return ValueError(f"behaverse:Task {element_id!r}: {why}")

    def named(word: str) -> str:
        if word in SHARED_NAMES:
            raise refused(f"write {SHARED_NAMES[word]}, not {word}: the runner translates it for the build")
        return SETTINGS[word]["unity"] if word in SETTINGS else word

    def translated(node: Any, within: str = "") -> Any:
        """`within` is the key `node` is under. A text that is a setting's name refers to it (`Reference`, `ParameterName`)."""
        if isinstance(node, list):
            return [translated(item, within) for item in node]
        if isinstance(node, str):
            return named(node)
        if not isinstance(node, dict):
            return node
        if "run_seed" in node:
            raise refused("run_seed is the run's setting: write it beside timeline, at the top of the Parameters")
        for name in SETTINGS:
            why = unapplied(name, instrument, node, within, outside) if name in node else ""
            if why:
                raise refused(why)
        return {named(key): translated(value, key) for key, value in node.items()}

    timelines = parameters.get("Timelines")
    for name, definition in timelines.items() if isinstance(timelines, dict) else ():
        if "Seed" in definition:
            raise refused(f"write run_seed beside timeline, not Seed on timeline {name}: the runner translates it for the build")
    config = translated({key: value for key, value in parameters.items() if key != "run_seed"})
    if "run_seed" in parameters:
        seed = parameters["run_seed"]
        if not isinstance(seed, int) or isinstance(seed, bool) or not -2**31 <= seed < 2**31:
            raise refused(f"run_seed is a whole number of 32 bits, not {seed!r}")
        timelines = config.get("Timelines") or {}
        config["Timelines"] = {**timelines, timeline: {**timelines.get(timeline, {}), "Seed": seed}}
    return config


def unapplied(name: str, instrument: str, beside: dict[str, Any], within: str, outside: bool) -> str:
    """Why the build would not apply the setting `name` written among the settings `beside` it; empty when it would."""
    if instrument not in SETTINGS[name]["instruments"]:
        return f"the Unity build has no {name} for {instrument}"
    if within != "Parameters":
        return f"{name} is the setting of a block or a trial: write it under its Parameters"
    if name == "response_window_duration":
        if instrument == "NB" and not (beside.get("PlayerPaced") is True and beside.get("UseNonMatchButton") is True):
            return ("an N-back item takes a response for stimulus_duration + InterStimulusInterval; response_window_duration "
                    "applies only beside PlayerPaced: true and UseNonMatchButton: true")
        if instrument in ("RE", "SART") and not outside:
            return ("a letter takes a response for stimulus_duration + InterStimulusInterval; response_window_duration applies "
                    "only when the answers come from outside the build")
    return ""


def task_payload(element: dict[str, Any], auto: bool = False, plan: dict[str, dict[str, Any]] | None = None,
                 resolved: dict[str, Any] | None = None) -> dict[str, Any]:
    """Built as the browser runner's unityPayload.ts builds it; `resolved` holds the attributes with their placeholders filled."""
    element_id = str(element.get("id"))
    written = (behaverse_extension(element) or {}).get("attributes") or {}
    attrs = {key: (resolved or {}).get(key, value) for key, value in written.items()}
    instrument = str(attrs.get("instrument") or "")
    if not instrument:
        raise ValueError(f"behaverse:Task {element_id!r} has no instrument; set it to a task the Unity build ships")
    # The task's `timeline` is the one place that says what runs.
    timeline = str(attrs.get("timeline") or "")
    if not timeline:
        raise ValueError(f"behaverse:Task {element_id!r} names no timeline, so it has no trials to run; set its timeline to one "
                         "the build ships for the instrument, or to one the Parameters wired into it define under Timelines")
    # The task's GameConfig: the plan's `parameters`, less the keys that set its attributes.
    parameters = dict(element.get("parameters") or {})
    # `Bot:` is not GameConfig: how the build's bot plays the task, sent to Unity as the payload's own `bot`.
    bot_settings = parameters.pop("Bot", None)
    bot_settings = bot_settings if isinstance(bot_settings, dict) else {}
    authored = [key for key in WHO_ANSWERS_KEYS if key in bot_settings]
    if authored:
        raise ValueError(f"behaverse:Task {element_id!r}: `Bot:` sets how the build's bot plays, not who answers "
                         f"({', '.join(authored)}); draw who takes the task instead")
    source = answered_by(element, plan or {}, auto)
    # `scene` is the wire's name for the instrument (Unity's `Activity.Scene`).
    payload: dict[str, Any] = {"scene": instrument, "timeline": timeline, "agentType": "human" if source == "human" else "bot",
                               "configMode": "builtin", "metadata": {"studyflowNodeId": element_id}}
    # `Timelines` defines timelines; Unity null-merges `parameters` over the build's own, so an empty entry would erase one.
    timelines = parameters.get("Timelines")
    if isinstance(timelines, dict):
        empty = [name for name, definition in timelines.items() if definition is None]
        if empty:
            raise ValueError(f"behaverse:Task {element_id!r} defines no timeline called {', '.join(empty)}: Timelines defines "
                             "timelines; the one that runs is the task's timeline")
    if parameters:
        payload["configMode"] = "inline"
        payload["parameters"] = game_config(element_id, instrument, timeline, parameters, outside=source == "messages")
    # Along message flows, Unity waits for each answer from outside; the build's own bot answers by itself.
    bot = {**bot_settings, **({"ResponseSource": "external"} if source == "messages" else {})}
    if source != "human" and bot:
        payload["bot"] = bot
    return payload


# The build in a frame, as the browser runner embeds it; its `studyflow:*` events reach the runner over plain HTTP.
STAGE_HTML = """<!doctype html>
<meta charset="utf-8">
<title>Behaverse — __TITLE__</title>
<style>
  html, body { margin: 0; height: 100%; background: #231F20; }
  iframe { border: 0; width: 100%; height: 100%; display: block; }
  #status { position: fixed; inset: 0; display: grid; place-items: center; background: #231F20;
            color: #ddd; font: 16px system-ui, sans-serif; }
  #status[hidden] { display: none; }
</style>
<div id="status">Loading the task…</div>
<iframe id="unity" src="__MOUNT__/index.html?skipDebugMenu=1" allow="autoplay; fullscreen"></iframe>
<script>
const PAYLOAD = __PAYLOAD__;
const STAGE = __STAGE__;
const frame = document.getElementById('unity');
const status = document.getElementById('status');
const post = (path, body) => fetch(path, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}).catch(() => {});
const runtime = () => frame.contentWindow && frame.contentWindow.unityInstance;
function send(method, value) {
  for (const name of ['AssessmentRuntime', 'GameManager']) {
    try { runtime().SendMessage(name, method, value); } catch (e) { /* the other name carries the runtime */ }
  }
}

let started = false;
function start() {
  if (started || !runtime()) return;
  started = true;
  status.textContent = 'Starting the task… (click the page for full screen)';
  setTimeout(() => { status.hidden = true; }, 1000);
  send('RunCognitiveTask', JSON.stringify(PAYLOAD));
}
window.addEventListener('studyflow:Ready', start);

// The build's canvas is a fixed 960x600 in the top-left; scale it to fill the window (same origin, so we may).
function fit() {
  const doc = frame.contentDocument;
  const canvas = doc && doc.querySelector('#unity-canvas');
  if (!canvas) return;
  const scale = Math.min(innerWidth / 960, innerHeight / 600);
  Object.assign(canvas.style, { position: 'fixed', left: '0', top: '0', right: '0', bottom: '0', margin: 'auto',
    width: Math.floor(960 * scale) + 'px', height: Math.floor(600 * scale) + 'px' });
  doc.body.style.overflow = 'hidden';
}
frame.addEventListener('load', () => { fit(); setInterval(fit, 1000); });
addEventListener('resize', fit);
// Full screen needs a gesture: one click or key anywhere on the page.
for (const type of ['click', 'keydown']) addEventListener(type, () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
}, { once: false });
const poll = setInterval(() => {
  if (window.studyflowReady || (frame.contentWindow && frame.contentWindow.studyflowReady)) { clearInterval(poll); start(); }
}, 100);

// Along the task's message flows: the runner sends the trial as the build describes it (its stimulus, the options it
// takes, its window) and waits for the answer that names it. An answer that names none of the options is injected with
// no Response, which ends the trial at once, unanswered; with no answer at all, the trial's own window ends it.
async function answer(d) {
  const options = d.ResponseOptions;
  const reply = await fetch('/respond', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ RequestId: d.RequestId, TrialIndex: d.TrialIndex, Stimulus: d.Stimulus, ResponseOptions: options,
      MaxResponseTime: d.MaxResponseTime, Scene: STAGE.scene, Screenshot: d.Screenshot || undefined }),
  }).then((r) => r.json()).catch(() => ({}));
  if (!options.includes(reply.Response)) {
    send('InjectResponse', JSON.stringify({ RequestId: d.RequestId, Response: null, Agent: { Id: reply.Agent } }));
    return;
  }
  send('InjectResponse', JSON.stringify({ RequestId: d.RequestId, Response: reply.Response, ResponseOptionIndex: options.indexOf(reply.Response), Agent: { Id: reply.Agent } }));
  post('/trial', { TrialIndex: d.TrialIndex, Response: reply.Response, Agent: reply.Agent });
}

const seen = new Set();
window.addEventListener('studyflow:AwaitingResponse', (e) => {
  const d = e.detail;
  if (STAGE.source !== 'messages' || !d || !Array.isArray(d.ResponseOptions) || d.ResponseOptions.length === 0 || seen.has(d.RequestId)) return;
  seen.add(d.RequestId);
  answer(d);
});
window.addEventListener('studyflow:Event', (e) => post('/event', e.detail));
window.addEventListener('studyflow:TaskCompleted', (e) => {
  const d = e.detail;
  if (!d || d.TaskId !== STAGE.scene || (STAGE.timeline && d.TimelineId && d.TimelineId !== STAGE.timeline)) return;
  status.hidden = false;
  status.textContent = d.IsCompleted ? 'Task complete — you can close this tab.' : 'The task stopped before the end.';
  post('/completed', d);
});
</script>
"""


def along_messages(payload: dict[str, Any]) -> bool:
    """Whether the task's trials are answered along its message flows: only the runner sets `ResponseSource`."""
    return (payload.get("bot") or {}).get("ResponseSource") == "external"


def stage_page(payload: dict[str, Any]) -> bytes:
    title = f"{payload['scene']} / {payload['timeline']}"
    stage = {"scene": payload["scene"], "timeline": payload["timeline"],
             "source": "messages" if along_messages(payload) else "unity"}
    page = (STAGE_HTML.replace("__TITLE__", title).replace("__MOUNT__", BUILD_MOUNT)
            .replace("__PAYLOAD__", json.dumps(payload)).replace("__STAGE__", json.dumps(stage)))
    return page.encode()


class Stage(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port: int, build: Path, page: bytes, events: Path, exchange: Exchange | None = None,
                 context: dict[str, Any] | None = None) -> None:
        super().__init__(("127.0.0.1", port), StageHandler)
        self.build = build.resolve()
        self.page = page
        self.events = events
        self.exchange = exchange
        self.context = context or {}
        self.recorded = Trials()
        self.trials = 0
        self.completion: dict[str, Any] = {}
        self.done = threading.Event()
        self.lock = threading.Lock()


class StageHandler(chromium.PageHandler):
    server: Stage

    def do_GET(self) -> None:  # noqa: N802 - the http.server contract
        path = self.path.split("?", 1)[0]
        if path == "/":
            return self.reply(200, self.server.page, "text/html; charset=utf-8")
        if not path.startswith(BUILD_MOUNT + "/"):
            return self.reply(404, b"not found")
        target = (self.server.build / unquote(path[len(BUILD_MOUNT) + 1:])).resolve()
        if not target.is_relative_to(self.server.build) or not target.is_file():
            return self.reply(404, b"not found")
        # Unity's compression suffixes name the encoding; `.unityweb` is its decompression-fallback build, served raw.
        name = target.name
        encoding = {".gz": "gzip", ".br": "br"}.get(target.suffix)
        if encoding:
            name = name[: -len(target.suffix)]
        suffix = Path(name).suffix.lower()
        self.send_response(200)
        self.send_header("Content-Type", MIME.get(suffix) or mimetypes.guess_type(name)[0] or "application/octet-stream")
        if encoding:
            self.send_header("Content-Encoding", encoding)
        self.send_header("Content-Length", str(target.stat().st_size))
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.end_headers()
        with target.open("rb") as file:
            shutil.copyfileobj(file, self.wfile)

    def do_POST(self) -> None:  # noqa: N802 - the http.server contract
        length = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            return self.reply(400, b"invalid JSON")
        server = self.server
        if self.path == "/respond":
            answer = answer_of(server.exchange, body) if server.exchange and isinstance(body, dict) else {}
            return self.reply(200, json.dumps(answer).encode(), "application/json")
        if self.path == "/event":
            # The run's own context rides on every event: the build records the trial, this says whose it is.
            line = {**body, "context": server.context} if isinstance(body, dict) else body
            with server.lock:
                if isinstance(body, dict):
                    tally(server.recorded, body)
                with server.events.open("a") as file:
                    file.write(json.dumps(line, separators=(",", ":")) + "\n")
        elif self.path == "/trial":
            with server.lock:
                server.trials += 1
            print(f"    trial {body.get('TrialIndex', '?')}: {body.get('Response')}  ({body.get('Agent', 'bot')})", flush=True)
        elif self.path == "/completed":
            server.completion = body if isinstance(body, dict) else {}
            server.done.set()
        else:
            return self.reply(404, b"not found")
        self.reply(204)


def open_stage(url: str) -> subprocess.Popen | None:
    """The stage in a Chromium window of its own, full screen, that this runner closes when the task is done."""
    return chromium.open_page(url, lambda binary, profile: stage_argv(binary, url, profile))


def stage_argv(binary: str, url: str, profile: str) -> list[str]:
    """`chromium.UNTHROTTLED`: Chrome throttles an occluded window to 1 fps, stretching every timed phase whatever
    `Bot.Speed` says."""
    return [binary, f"--app={url}", f"--user-data-dir={profile}", "--start-fullscreen", "--no-first-run",
            "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required", *chromium.UNTHROTTLED]


REPO = Path(__file__).resolve().parents[2]  # plugins/behaverse/unity.py
UNITY_BUILD_DEFAULTS = [REPO / "run" / "assessment-unity" / "Build" / "WebGL", REPO.parent / "assessment-unity" / "Build" / "WebGL"]


def build_dir(explicit: Path | None) -> Path:
    if explicit is not None:
        return explicit
    if os.environ.get("UNITY_BUILD_PATH"):
        return Path(os.environ["UNITY_BUILD_PATH"])
    return next((d for d in UNITY_BUILD_DEFAULTS if (d / "index.html").is_file()), UNITY_BUILD_DEFAULTS[0])


def checked_build(explicit: Path | None) -> Path:
    build = build_dir(explicit)
    if not (build / "index.html").is_file():
        raise FileNotFoundError(f"no Unity WebGL build at {build} — set UNITY_BUILD_PATH (or --build) to the Build/WebGL folder, or check out assessment-unity beside this repo")
    return build


def check(args: argparse.Namespace) -> None:
    checked_build(args.build)


def play(step: Step, args: argparse.Namespace) -> dict[str, Any]:
    """One task: serve, open, wait for the completion, which is its result."""
    element, plan, state = step.element, step.elements, step.values
    payload = task_payload(element, auto=args.auto or bool(step.options.get("auto")), plan=plan, resolved=step.attributes)
    build = checked_build(args.build)
    events = open_records(step)
    exchange = exchange_of(step, STRUCTURES) if along_messages(payload) else None
    stage = Stage(args.port, build, stage_page(payload), events, exchange, record_context(element, plan, state))
    threading.Thread(target=stage.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{stage.server_port}/"
    print(f"□ {element.get('name') or element['id']}: {payload['scene']} / {payload['timeline']} ({payload['agentType']}) — {url}", flush=True)
    if exchange:
        print(f"    each trial goes along {exchange.flow} to {exchange.partner}, and its answer comes back", flush=True)
    browser = None if args.no_browser else open_stage(url)
    deadline = time.monotonic() + args.timeout if args.timeout else None
    try:
        while not stage.done.wait(0.1):
            if step.cancelled:
                raise Cancelled(f"{step.id} was stopped")
            if deadline and time.monotonic() > deadline:
                raise TimeoutError(f"no completion from the task within {args.timeout}s")
    except BaseException:
        # Stopped or failed: the walk hears at once, and the window closes behind the answer, on a thread the process
        # does not exit before.
        threading.Thread(target=chromium.close, args=(stage, browser)).start()
        raise
    # The completion notice stays up for a moment before the window goes, unless the walk stops the step meanwhile.
    shown = time.monotonic() + 1.0
    while browser is not None and time.monotonic() < shown and not step.cancelled:
        time.sleep(0.1)
    chromium.close(stage, browser)
    completion = stage.completion
    if not completion.get("IsCompleted"):
        raise RuntimeError(f"the task stopped before the end: {completion or 'no detail'}")
    print(f"    completed {completion.get('TaskId')} / {completion.get('TimelineId')} after {stage.trials} answered trials", flush=True)
    result = {**completion, "trials": stage.trials, "blocks": block_counts(stage.recorded)}
    if events.exists():
        result["events"] = str(events)
    return result  # under the task's id, so a later step can cite it (`{Play.trials}`)
