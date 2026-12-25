"""The runner SDK: the partial-runner contract (packages/runtime-local/CONTRACT.md), for a runner written in Python.

A runner is one process for the whole run. The local runtime starts it, asks it once which elements it takes, and
then hands it one element at a time, as JSON-RPC 2.0 on its stdin and stdout, one message a line:

    import sys
    from runner import serve     # this folder, which the local runtime puts on a runner's PYTHONPATH

    def claims(plan):            # the ids of the elements this runner takes
        return [eid for eid, e in plan["elements"].items() if e["attributes"].get("implementation", "").startswith("echo://")]

    def execute(step):           # one hand-off; what it returns is the step's result
        return step.attributes["implementation"].removeprefix("echo://")  # its {placeholders} are filled in

    if __name__ == "__main__":
        sys.exit(serve(claims, execute))

Anything the runner prints goes to the run log; what it writes to stderr, and what a command it starts prints, stays
on the terminal.
"""

from __future__ import annotations

import json
import math
import os
import queue
import sys
import threading
import time
from pathlib import Path
from typing import Any, Callable

from feel import PLACEHOLDER, evaluate  # the local runtime's FEEL, beside this module, and a `{name}` citation as it reads one

PROTOCOL = 3
STUDYFLOW = "https://w3id.org/studyflow/core"


class Cancelled(Exception):
    """The walk stopped the step: a timer at a boundary event ran out, it outlasted `--step-timeout`, or the run ended."""


class BpmnError(Exception):
    """A failure that throws the BPMN error of `code`: an error boundary event naming an error of that `errorCode`
    catches it, on the step or on an activity around it."""

    def __init__(self, code: str, message: str = "") -> None:
        super().__init__(message or code)
        self.code = code


def extension(element: dict[str, Any], namespace: str, kind: str | None = None) -> dict[str, Any] | None:
    """The element's first extension entry of `namespace`, of type `kind` when given (case aside: `simulatedActor`)."""
    return next((ext for ext in element.get("extensions") or [] if ext.get("namespace") == namespace
                 and (kind is None or str(ext.get("type") or "").lower() == kind.lower())), None)


def attribute(element: dict[str, Any], name: str) -> Any:
    """The element's own `name`, else the first of its extension entries' that has one; None when none has."""
    held = [(element.get("attributes") or {}).get(name), *((ext.get("attributes") or {}).get(name) for ext in element.get("extensions") or [])]
    return next((value for value in held if value), None)


def actor_implementation(pool: dict[str, Any]) -> str:
    """The `implementation` of a pool's `studyflow:Actor`: who plays it (`simulate://random`, `ollama://…`)."""
    return str(((extension(pool, STUDYFLOW, "actor") or {}).get("attributes") or {}).get("implementation") or "")


def pools_played_by(plan: dict[str, Any], plays: Callable[[dict[str, Any]], Any]) -> list[str]:
    """The ids of the pools with no process of their own that `plays(pool)` takes: those a runner answers for."""
    return [eid for eid, element in (plan.get("elements") or {}).items() if element.get("type") == "participant"
            and not (element.get("attributes") or {}).get("processRef") and plays(element)]


def dig(value: Any, fields: list[str]) -> Any:
    for field in fields:
        value = value.get(field) if isinstance(value, dict) else getattr(value, field, None)
        if value is None:
            break
    return value


def stores(plan: dict[str, Any]) -> dict[str, str]:
    """The data stores, by name to id: each one value for the whole study, under its id in the state."""
    return {e.get("name") or eid: eid for eid, e in (plan.get("elements") or {}).items() if e.get("type") == "dataStore"}


def resolve(path: str, element_id: str, values: dict[str, Any], plan: dict[str, Any], held: Callable[[str], Any] | None = None) -> Any:
    """The placeholder rule (docs/reference.qmd, "Placeholders"); None when nothing holds the name. `held` gives an
    element's result by id or name, for a runner holding results `values` lacks (a table it loads from its artifact)."""
    head, *fields = path.split(".")
    tree = values.get("state") or {}
    if head == "state":
        return dig(tree, fields)
    elements = plan.get("elements") or {}
    scope = element_id
    while scope:
        found = dig(tree.get(scope), [head, *fields])
        if found is not None:
            return found
        scope = (elements.get(scope) or {}).get("parent")
    store = stores(plan).get(head)
    if store is not None and (found := dig(tree.get(store), fields)) is not None:
        return found
    if held is None:
        ids = {name: eid for eid, name in (plan.get("names") or {}).items()}
        held = lambda name: values.get(name, values.get(ids.get(name, "")))  # noqa: E731
    found = dig(held(head), fields)
    if found is None and head == "reached" and not fields:
        # The element's own counter, never a container's: one no run reached counts 0.
        return dig(tree.get("_meta"), ["reached", element_id]) or 0
    return found


def text_of(value: Any) -> str:
    """As the walk fills it into a text (tests/fixtures/placeholders.json): a text as is, else compact JSON with whole
    numbers bare, and what has no JSON (a table) as Python prints it."""
    if isinstance(value, str):
        return value

    def whole(held: Any) -> Any:
        if isinstance(held, float) and held.is_integer() and abs(held) < 1e21:
            return int(held)
        if isinstance(held, dict):
            return {key: whole(item) for key, item in held.items()}
        return [whole(item) for item in held] if isinstance(held, (list, tuple)) else held

    try:
        return json.dumps(whole(finite(value)), separators=(",", ":"), ensure_ascii=False)
    except (TypeError, ValueError):
        return str(value)


def fill(text: Any, element_id: str, values: dict[str, Any], plan: dict[str, Any], held: Callable[[str], Any] | None = None) -> str:
    """A placeholder that does not resolve is left as written. YAML reads an unquoted `{name}` as a one-key mapping;
    that is the placeholder too."""
    if isinstance(text, dict) and len(text) == 1 and None in text.values():
        text = f"{{{next(iter(text))}}}"
    return PLACEHOLDER.sub(lambda m: m.group(0) if (v := resolve(m.group(1), element_id, values, plan, held)) is None else text_of(v), str(text))


def read(text: Any, element_id: str, values: dict[str, Any], plan: dict[str, Any], held: Callable[[str], Any] | None = None) -> Any:
    """One placeholder alone is what it names, as held (a number stays a number, nothing is None); other text is
    filled, and what is no text is itself."""
    if not isinstance(text, str):
        return text
    whole = PLACEHOLDER.fullmatch(text.strip())
    return resolve(whole.group(1), element_id, values, plan, held) if whole else fill(text, element_id, values, plan, held)


class Step:
    """One hand-off: an element to run, or one message to a pool this runner plays."""

    def __init__(self, element_id: str, plan: dict[str, Any], values: dict[str, Any], message: dict[str, Any] | None = None,
                 run_dir: Path | None = None, cache: Path | None = None, wire: "_Wire | None" = None,
                 conversation: dict[str, Any] | None = None, attributes: dict[str, Any] | None = None,
                 asker: dict[str, Any] | None = None, handoff: Any = None) -> None:
        self.id = element_id
        # The id of the `execute` request: every message about this hand-off names it, as two may run one element at once.
        self.handoff = handoff
        self.plan = plan
        self.elements: dict[str, dict[str, Any]] = plan.get("elements") or {}
        self.element: dict[str, Any] = self.elements.get(element_id) or {}
        # The element's attributes with the walk's placeholders resolved: one that is a placeholder alone is what it
        # cites, as held; `element["attributes"]` keeps them as written.
        self.attributes: dict[str, Any] = attributes or {}
        # The run's values as handed over: each element's by its id, and the state tree under `state`.
        self.values = values
        # The message sent to the pool, when the element is a pool this runner plays.
        self.message = message
        # Under `memory: conversation`: `{"id", "turn"}`, one conversation per instance asking, and the exchanges before
        # this one. A `turn` the runner has no record of means it was started again, and lost the conversation.
        self.conversation = conversation
        # `{"id", "n", "step"}`: the instance asking, how many messages it sent the pool before, and the step that sent
        # this one. A draw keyed by it repeats on a re-run.
        self.asker = asker
        self.options: dict[str, Any] = plan.get("options") or {}
        self.seed = (plan.get("study") or {}).get("seed")
        self.run_dir = run_dir or Path.cwd()
        self.cache = cache or self.run_dir / ".cache"
        self.bound: dict[str, Any] = {}
        self.written: dict[str, dict[str, Any]] = {}
        self.record: dict[str, Any] = {}
        self.unanswered = False
        self._wire = wire
        self._inbox: "queue.Queue[dict[str, Any] | None]" = queue.Queue()
        self._cancelled = threading.Event()

    # --- what the step hands back ---

    def bind(self, key: str, value: Any) -> None:
        """A value later steps read, under the id it is bound to (a data edge's target). The step's own result is what
        `execute` returns."""
        self.bound[key] = value

    def outputs(self, result: Any) -> None:
        """Bind `result` into each data output, narrowed by its `transformation` (FEEL over `result` and the properties
        in scope), as the walk would; a runner that binds none leaves them to the walk."""
        for binding in self.element.get("outputs") or []:
            if binding.get("target"):
                narrowed = evaluate(binding["transformation"], {**self.in_scope(), "result": result}) \
                    if binding.get("transformation") else result
                self.bind(binding["target"], narrowed)

    def in_scope(self) -> dict[str, Any]:
        """The data stores and the properties in scope of the step, by name, an inner scope shadowing an outer one:
        what its expressions read."""
        tree = self.values.get("state") or {}
        chain: list[str] = []
        scope = self.id
        while scope:
            chain.append(scope)
            scope = str((self.elements.get(scope) or {}).get("parent") or "")
        held: dict[str, Any] = {name: tree[store] for name, store in stores(self.plan).items() if store in tree}
        for each in reversed(chain):
            held.update(tree.get(each) or {})
        return held

    def write(self, scope: str, name: str, value: Any) -> None:
        """A property of a scope: `state.<scope>.<name>`. A data store is written by binding its value under the id of
        a reference to it, or its own."""
        self.written.setdefault(scope, {})[name] = value

    def no_reply(self) -> None:
        """As a participant who never replies: the step that asked waits until a boundary event around it ends the wait."""
        self.unanswered = True

    def note(self, **record: Any) -> None:
        """The things the step ran with (a package version, a model digest, the request as sent): kept in its record, never
        read as a value."""
        self.record.update(record)

    # --- what the step reads ---

    def resolve(self, path: str, scope: str | None = None) -> Any:
        return resolve(path, scope or self.id, self.values, self.plan)

    def fill(self, text: Any, scope: str | None = None) -> str:
        return fill(text, scope or self.id, self.values, self.plan)

    def read(self, text: Any, scope: str | None = None) -> Any:
        return read(text, scope or self.id, self.values, self.plan)

    # --- messages, along the flows of the element (or of the sub-process or pool around it) ---

    def send(self, flow: str, content: Any, id: str | None = None, in_reply_to: str | None = None) -> None:  # noqa: A002 - the message's own field
        message = {"element": self.id, "handoff": self.handoff, "flow": flow, "content": content}
        if id:
            message["id"] = id
        if in_reply_to:
            message["inReplyTo"] = in_reply_to
        if self._wire:
            self._wire.notify("message", message)

    def receive(self, timeout: float | None = None) -> dict[str, Any] | None:
        """The next message into the element: `{"id", "flow", "content", "inReplyTo"?}`. None when `timeout` seconds
        pass without one; raises `Cancelled` when the walk stops the step."""
        try:
            message = self._inbox.get(timeout=timeout)
        except queue.Empty:
            return None
        if message is None:
            raise Cancelled(f"{self.id} was stopped")
        return message

    def ask(self, flow: str, content: Any, id: str, timeout: float | None = None) -> dict[str, Any] | None:  # noqa: A002
        """Send a message and wait for the one that answers it (`inReplyTo`); others that arrive meanwhile are dropped."""
        self.send(flow, content, id=id)
        deadline = None if timeout is None else time.monotonic() + timeout
        while True:
            left = None if deadline is None else max(0.0, deadline - time.monotonic())
            message = self.receive(left)
            if message is None or message.get("inReplyTo") == id:
                return message

    @property
    def cancelled(self) -> bool:
        return self._cancelled.is_set()

    def unless_cancelled(self, work: Callable[[], Any]) -> Any:
        """Runs `work()` on its own thread. When the walk stops the step first, `Cancelled` is raised at once and the work
        (a robot's move, a model's request) finishes behind the answer, so the walk does not end a runner costly to start
        again. Work that can stop checks `cancelled` instead."""
        outcome: "queue.Queue[tuple[bool, Any]]" = queue.Queue()

        def run() -> None:
            try:
                outcome.put((True, work()))
            except BaseException as error:  # noqa: BLE001 - raised again on the hand-off's own thread
                outcome.put((False, error))

        if not self.cancelled:
            threading.Thread(target=run, daemon=True).start()
        while not self.cancelled:
            try:
                done, value = outcome.get(timeout=0.05)
            except queue.Empty:
                continue
            if done:
                return value
            raise value
        raise Cancelled(f"{self.id} was stopped")

    def prompt(self, text: str, default: str = "") -> str:
        """Ask the person running the study, on the walk's terminal; `default` when there is none to ask."""
        return str(self._wire.request("prompt", {"element": self.id, "text": text, "default": default})) if self._wire else default

    def log(self, text: str) -> None:
        if self._wire:
            self._wire.notify("log", {"element": self.id, "text": text})
        else:
            print(text, file=sys.stderr)

    def handback(self, result: Any, started: float) -> dict[str, Any]:
        out: dict[str, Any] = {"durationMs": round((time.perf_counter() - started) * 1000, 1)}
        if result is not None:
            out["result"] = result
        for key, held in (("values", self.bound), ("state", self.written), ("record", self.record)):
            if held:
                out[key] = held
        if self.unanswered:
            out["noReply"] = True
        return out


def finite(value: Any) -> Any:
    """Every NaN or infinity as None: Python's `json` writes `NaN` and `Infinity`, which the walk's parser refuses,
    losing the hand-back."""
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, dict):
        return {key: finite(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [finite(item) for item in value]
    return value


class _Wire:
    """JSON-RPC 2.0, one message a line: requests in, responses and notifications out, and requests of its own."""

    def __init__(self, reader: Any, writer: Any) -> None:
        self.reader, self.writer = reader, writer
        self.lock = threading.Lock()
        self.asked = 0
        self.answers: dict[str, "queue.Queue[dict[str, Any]]"] = {}
        self.ending: Any = None  # the `shutdown` request, answered once the runner has closed

    def send(self, message: dict[str, Any]) -> None:
        payload = {"jsonrpc": "2.0", **message}
        try:
            line = json.dumps(payload, default=str, separators=(",", ":"), allow_nan=False)
        except ValueError:  # a NaN or an infinity, which JSON has no word for: it travels as null
            line = json.dumps(finite(payload), default=str, separators=(",", ":"))
        with self.lock:
            self.writer.write(line + "\n")
            self.writer.flush()

    def notify(self, method: str, params: dict[str, Any]) -> None:
        self.send({"method": method, "params": params})

    def request(self, method: str, params: dict[str, Any]) -> Any:
        with self.lock:
            self.asked += 1
            request_id = f"r{self.asked}"
        answer: "queue.Queue[dict[str, Any]]" = queue.Queue()
        self.answers[request_id] = answer
        self.send({"id": request_id, "method": method, "params": params})
        return answer.get().get("result")


class _Log:
    """The runner's `print`s: each line a `log` notification, named for the element whose hand-off printed it."""

    def __init__(self, wire: _Wire, current: threading.local) -> None:
        self.wire, self.current, self.pending = wire, current, ""

    def write(self, text: str) -> int:
        *lines, self.pending = (self.pending + text).split("\n")
        for line in lines:
            if line.strip():
                self.wire.notify("log", {"element": getattr(self.current, "element", None), "text": line.rstrip()})
        return len(text)

    def flush(self) -> None:
        pass


def serve(claims: Callable[[dict[str, Any]], Any], execute: Callable[[Step], Any], *, live: bool = True,
          name: str | None = None, close: Callable[[], None] | None = None, terminal: bool = False) -> int:
    """Speak the contract until the walk says `shutdown`. `claims(plan)` gives the ids this runner takes (or
    `{"elements": [...], "live": False}` for ones a re-run may skip); `execute(step)` returns the result or raises,
    what it bound still handed back. A hand-off that overlaps another runs on a thread of its own, so `execute` must
    keep no hand-off's state where another's may overwrite it. `close()` runs at shutdown; `terminal` leaves what the
    runner prints on the terminal, for one a person sits at."""
    # The wire keeps both pipes: a command the runner starts reads nothing and writes to the terminal, a `print` goes
    # to the run log, and `input()` finds no one (ask with `step.prompt`).
    wire = _Wire(os.fdopen(os.dup(0), "r", encoding="utf-8"), os.fdopen(os.dup(1), "w", encoding="utf-8"))
    os.dup2(os.open(os.devnull, os.O_RDONLY), 0)
    os.dup2(2, 1)
    sys.stdin = open(os.devnull)  # noqa: SIM115 - for the life of the process
    current = threading.local()
    sys.stdout = sys.stderr if terminal else _Log(wire, current)  # type: ignore[assignment]
    plan: dict[str, Any] = {}
    run: dict[str, Any] = {}
    steps: dict[str, Step] = {}

    def perform(request_id: Any, step: Step) -> None:
        current.element = step.id
        started = time.perf_counter()
        try:
            result = execute(step)
            wire.send({"id": request_id, "result": step.handback(result, started)})
        except BaseException as error:  # noqa: BLE001 - reported to the walk, which records it
            data = step.handback(None, started)
            if isinstance(error, BpmnError):
                data["errorCode"] = error.code
            wire.send({"id": request_id, "error": {
                "code": 2 if isinstance(error, Cancelled) else 1,
                "message": f"{type(error).__name__}: {error}",
                "data": data,
            }})
        finally:
            steps.pop(str(request_id), None)

    # Hand-offs run here, on the main thread, where a library may insist on being (a GUI toolkit, a signal handler);
    # one that arrives while another runs gets a thread of its own. The wire is read beside them.
    work: "queue.Queue[tuple[Any, Step] | None]" = queue.Queue()
    free = threading.Event()
    free.set()

    def listen() -> None:
        nonlocal plan, run
        for line in wire.reader:
            if not line.strip():
                continue
            message = json.loads(line)
            method, params, request_id = message.get("method"), message.get("params") or {}, message.get("id")
            if method is None:  # an answer to a request of ours
                waiting = wire.answers.pop(str(request_id), None)
                if waiting:
                    waiting.put(message)
            elif method == "initialize":
                try:
                    plan = json.loads(Path(params["plan"]).read_text())
                    run = params.get("run") or {}
                    claimed = claims(plan)
                except Exception as error:  # noqa: BLE001 - what it lacks to run this study (a build, a device), said before the walk starts
                    wire.send({"id": request_id, "error": {"code": 1, "message": f"{type(error).__name__}: {error}"}})
                    continue
                answer = claimed if isinstance(claimed, dict) else {"elements": claimed, "live": live}
                wire.send({"id": request_id, "result": {"protocol": PROTOCOL, "runner": name or Path(sys.argv[0]).resolve().parent.name, **answer}})
            elif method == "execute":
                # Known from the moment it is asked for, so a message or a cancel the walk sends right after reaches
                # it even before it starts to run.
                step = Step(str(params.get("element")), plan, params.get("values") or {}, params.get("message"),
                            Path(run.get("dir") or "."), Path(run.get("cache") or ".cache"), wire,
                            params.get("conversation"), params.get("attributes"), params.get("asker"), request_id)
                steps[str(request_id)] = step
                if free.is_set():
                    free.clear()
                    work.put((request_id, step))
                else:
                    threading.Thread(target=perform, args=(request_id, step), daemon=True).start()
            elif method == "message":
                step = steps.get(str(params.get("handoff")))
                if step:
                    step._inbox.put(params.get("message"))
            elif method == "cancel":
                step = steps.get(str(params.get("handoff")))
                if step:
                    step._cancelled.set()
                    step._inbox.put(None)
            elif method == "shutdown":
                wire.ending = request_id
                break
            elif request_id is not None:
                wire.send({"id": request_id, "error": {"code": -32601, "message": f"no method {method}"}})
        # The walk is over, or gone without a word: what runs is stopped, so the runner closes and exits at once.
        for step in list(steps.values()):
            step._cancelled.set()
            step._inbox.put(None)
        work.put(None)

    threading.Thread(target=listen, daemon=True).start()
    while (job := work.get()) is not None:
        perform(*job)
        free.set()
    if close:
        close()
    if wire.ending is not None:
        wire.send({"id": wire.ending, "result": {}})
    return 0
