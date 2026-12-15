"""A step's exchange with the actor along message flows, and the records it writes, for a runner written in Python.

The rules of CONTRACT.md ("Messages", "The plan"), worked out once for every runner. A plugin names the messages its
steps exchange as a message flow's `messageRef` → `itemRef` → `structureRef` names them (`structures`: the one sent
and the one that answers it, such as a trial and its response).

    import exchange   # beside `runner`, on the PYTHONPATH the local runtime gives a runner
"""

from __future__ import annotations

import fcntl
import json
import os
import string
import threading
from pathlib import Path
from typing import Any

from runner import Cancelled, Step, attribute

# The element a step's message flows and data outputs may be drawn on instead of the step: a sub-process around it.
CONTAINERS = {"subprocess", "adhocsubprocess", "transaction"}
# The seconds an answer is waited for when the message gives no time to answer.
WAIT = 30.0


def element_process(element: dict[str, Any], plan: dict[str, dict[str, Any]]) -> str:
    """The process the element belongs to: its `parent`, followed outward while the parent is itself an element."""
    current = str(element.get("parent") or "")
    while current in plan and plan[current].get("parent"):
        current = str(plan[current]["parent"])
    return current


def pool_participants(process_id: str, plan: dict[str, dict[str, Any]]) -> list[str]:
    """The participants whose pool holds the process."""
    return [pid for pid, p in plan.items()
            if p.get("type") == "participant" and (p.get("attributes") or {}).get("processRef") == process_id]


def message_structure(flow: dict[str, Any], plan: dict[str, dict[str, Any]]) -> str:
    """The structure a message flow carries: its message's item definition (`structureRef`), '' when it names none."""
    message = plan.get(str((flow.get("attributes") or {}).get("messageRef") or "")) or {}
    item = plan.get(str((message.get("attributes") or {}).get("itemRef") or "")) or {}
    return str((item.get("attributes") or {}).get("structureRef") or "")


def talking_scope(element: dict[str, Any], plan: dict[str, dict[str, Any]]) -> str:
    """Its own message flows, else the nearest enclosing sub-process's, else its pool's, as the walk's `messageScope`
    does: BPMN draws a flow to a step in a sub-process only to the collapsed sub-process. A choreography task's band
    is two flows of its own, marked `band` (CONTRACT.md, "The plan")."""
    ends = {end for flow in plan.values() if flow.get("type") == "messageFlow"
            for end in ((flow.get("attributes") or {}).get("sourceRef"), (flow.get("attributes") or {}).get("targetRef"))}
    scope = str(element.get("id") or "")
    while scope not in ends:
        parent = str((plan.get(scope) or {}).get("parent") or "")
        if str((plan.get(parent) or {}).get("type") or "").lower() not in CONTAINERS:
            pool = next((pid for pid in pool_participants(element_process(element, plan), plan) if pid in ends), "")
            return pool or str(element.get("id") or "")
        scope = parent
    return scope


def message_partners(element: dict[str, Any], plan: dict[str, dict[str, Any]], structures: tuple[str, str]) -> list[str]:
    """A flow that names its message outranks one that does not, and counts only carrying the first of `structures` out
    or the second back; one naming another message is another plugin's exchange. More than one partner left is an
    ambiguity to fix in the diagram, not an order to guess."""
    sent, answered = structures
    typed: list[str] = []
    untyped: list[str] = []
    talking = talking_scope(element, plan)
    for flow_id, flow in plan.items():
        attrs = flow.get("attributes") or {}
        if flow.get("type") != "messageFlow" or talking not in (attrs.get("sourceRef"), attrs.get("targetRef")):
            continue
        outgoing = attrs.get("sourceRef") == talking
        structure = message_structure(flow, plan)
        if structure and structure not in structures:
            continue
        if structure and (structure == sent) != outgoing:
            raise ValueError(f"message flow {flow_id!r} carries {structure} the wrong way: {sent} leaves the step, "
                             f"{answered} comes back")
        other = attrs["targetRef"] if outgoing else attrs.get("sourceRef")
        end = plan.get(str(other)) or {}
        found = [str(other)] if end.get("type") == "participant" else pool_participants(element_process(end, plan), plan)
        into = typed if structure else untyped
        into += [pid for pid in found if pid not in into]
    partners = typed or untyped
    if len(partners) > 1:
        raise ValueError(f"{element.get('id')} exchanges messages with {', '.join(partners)}: name the message each flow "
                         f"carries (messageRef, {sent} or {answered}), or keep one partner")
    return partners


def exchange_flows(element: dict[str, Any], plan: dict[str, dict[str, Any]], structures: tuple[str, str]) -> tuple[str, str] | None:
    """The flow out and the flow back, when it has a partner (`message_partners`, which has checked the directions)."""
    if not message_partners(element, plan, structures):
        return None
    sent, answered = structures
    scope = talking_scope(element, plan)
    ends = [(flow_id, (flow.get("attributes") or {}), message_structure(flow, plan)) for flow_id, flow in plan.items()
            if flow.get("type") == "messageFlow"]
    out = [(flow_id, structure) for flow_id, attrs, structure in ends if attrs.get("sourceRef") == scope and structure in ("", sent)]
    back = [(flow_id, structure) for flow_id, attrs, structure in ends if attrs.get("targetRef") == scope and structure in ("", answered)]
    # A flow that names its message outranks one that does not, as in `message_partners`, so a pool's once-only untyped
    # message to a step in another pool ("all subjects complete") is not the step's exchange.
    out = [flow_id for flow_id, structure in out if structure] or [flow_id for flow_id, _ in out]
    back = [flow_id for flow_id, structure in back if structure] or [flow_id for flow_id, _ in back]
    if len(out) != 1 or len(back) != 1:
        raise ValueError(f"{scope} sends along one message flow and takes the answers back along one; "
                         f"it has {len(out)} out and {len(back)} back")
    return out[0], back[0]


def data_inputs(element: dict[str, Any], state: dict[str, Any], plan: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    """Its data inputs by source id, this run's value else null, as an unclaimed activity sends them (CONTRACT.md,
    "Messages"). A `studyflow:Parameters` configures the tool and says nothing to whoever answers, so it stays out."""
    elements = plan or {}

    def configures(source: str) -> bool:
        return any(str(ext.get("type") or "").lower() == "parameters" for ext in (elements.get(source) or {}).get("extensions") or [])

    return {source: state.get(source) for binding in element.get("inputs") or []
            if (source := binding.get("source")) and not configures(source)}


def memory_of(element: dict[str, Any], flow: str, elements: dict[str, dict[str, Any]]) -> str:
    """The innermost sub-process around the element that says (`memory`), else the actor's own, else `none`."""
    scope = element.get("parent")
    while scope:
        container = elements.get(scope) or {}
        memory = (container.get("attributes") or {}).get("memory")
        if memory:
            return str(memory)
        scope = container.get("parent")
    pool = elements.get(str(((elements.get(flow) or {}).get("attributes") or {}).get("targetRef") or "")) or {}
    return next((str(ext["attributes"]["memory"]) for ext in pool.get("extensions") or []
                 if (ext.get("attributes") or {}).get("memory")), str((pool.get("attributes") or {}).get("memory") or "none"))


def delivered_once(source: str, elements: dict[str, dict[str, Any]]) -> bool:
    """A prompt that rides with a step's first message only (`delivery: once`, the task's instructions), not with each."""
    return any(str((ext.get("attributes") or {}).get("delivery") or "") == "once"
               for ext in (elements.get(source) or {}).get("extensions") or [])


def option_named(content: Any, options: list[str]) -> str | None:
    """Its text, or a mapping's one value, matched whole without case, blanks, quotes, backticks and full stops at either
    end; one that only mentions an option names none ("NonMatch" holds "Match"). `replies.json` holds the cases, which
    a browser runner that reads replies is held to as well."""
    if isinstance(content, dict) and len(content) == 1:
        content = next(iter(content.values()))
    text = str(content or "").strip(string.whitespace + "`\"'.").lower()
    return next((option for option in options if option.lower() == text), None)


class Exchange:
    """Each message goes out along `flow`, the step's data inputs before its content, and the answer naming it
    (`inReplyTo`) comes back. `partner` names who answers, for what a runner shows."""

    def __init__(self, step: Step, flow: str, partner: str, inputs: dict[str, Any] | None = None) -> None:
        self.step, self.flow, self.partner, self.lock = step, flow, partner, threading.Lock()
        self.inputs = inputs or {}
        # A `once` prompt rides with the first message only when the actor remembers; else every prompt goes each time.
        elements = getattr(step, "elements", None) or {}
        remembers = memory_of(getattr(step, "element", None) or {}, flow, elements) in ("conversation", "window")
        self.once = {key for key in self.inputs if remembers and delivered_once(key, elements)}
        self.asked = False

    def ask(self, content: dict[str, Any], id: str, options: list[str], window: float | None = None) -> str | None:  # noqa: A002 - the message's own field
        """The option the answer names, else None. It counts a quarter second before `window` ends, so the tool can
        take it, and never under a second; without a window, within `WAIT`. One message awaits its answer at a time."""
        with self.lock:
            inputs = {key: value for key, value in self.inputs.items() if not (self.asked and key in self.once)}
            self.asked = True
            try:
                message = self.step.ask(self.flow, {**inputs, **content}, id=id,
                                        timeout=max(1.0, window - 0.25) if window and window > 0 else WAIT)
            except Cancelled:
                return None
        return option_named(message.get("content"), options) if message else None


def exchange_of(step: Step, structures: tuple[str, str]) -> Exchange | None:
    """None when the step has no message flows to exchange along."""
    element, plan = step.element, step.elements
    flows = exchange_flows(element, plan, structures)
    if flows is None:
        return None
    partner = ", ".join((plan.get(p) or {}).get("name") or p for p in message_partners(element, plan, structures))
    return Exchange(step, flows[0], partner, data_inputs(element, step.values, plan))


def output_scope(element: dict[str, Any], plan: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Its own data outputs, else the nearest enclosing sub-process's, as `talking_scope` climbs: one edge on a collapsed
    sub-process is where a study draws the dataset every task inside fills."""
    current = element
    while not (current.get("outputs") or []):
        parent = plan.get(str(current.get("parent") or ""))
        if str((parent or {}).get("type") or "").lower() not in CONTAINERS:
            return element
        current = parent
    return current


def records_uri(element: dict[str, Any], plan: dict[str, dict[str, Any]]) -> str:
    """Relative to the run directory: the `uri` its output edge targets (`output_scope`), else `<id>.events.jsonl`."""
    for binding in output_scope(element, plan).get("outputs") or []:
        uri = ((plan.get(str(binding.get("target"))) or {}).get("attributes") or {}).get("uri")
        if uri and not str(uri).endswith("/"):
            return str(uri)
    return f"{element['id']}.events.jsonl"


def open_records(step: Step) -> Path:
    """In the run directory, not `.cache`, which the run sweeps; emptied when this run writes it first."""
    step.run_dir.mkdir(parents=True, exist_ok=True)
    events = step.run_dir / records_uri(step.element, step.elements)
    events.parent.mkdir(parents=True, exist_ok=True)
    if not opened_this_run(step.cache, events):
        events.unlink(missing_ok=True)
    return events


def opened_this_run(cache: Path, records: Path) -> bool:
    """Several steps may write one dataset, and a step once per subject: the first in a run starts it empty, the rest
    append. A run is the walk's pid (`STUDYFLOW_RUN_PID`); steps that start at once take turns under a lock."""
    marker = cache / "events.written.json"
    run = os.environ.get("STUDYFLOW_RUN_PID", "")
    cache.mkdir(parents=True, exist_ok=True)
    with _MARKER, open(cache / "events.written.lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            written = json.loads(marker.read_text())
        except (OSError, ValueError):
            written = {}
        if written.get(str(records)) == run:
            return True
        written[str(records)] = run
        marker.write_text(json.dumps(written))
        return False


# The marker's lock within this process: `flock` orders processes, and threads of one process take turns here.
_MARKER = threading.Lock()


def schema_columns(element: dict[str, Any], plan: dict[str, dict[str, Any]]) -> list[dict[str, Any]] | None:
    """A CSVW table schema's columns, under `tableSchema` or at its top, each with a `name`; None without a body. A
    runner that reads one lists `pyyaml`."""
    body = attribute(plan.get(str(attribute(element, "schema") or "")) or {}, "body")
    if body is None or (isinstance(body, str) and not body.strip()):
        return None
    import yaml
    table = (yaml.safe_load(body) if isinstance(body, str) else body) or {}
    listed = (table.get("tableSchema") or table).get("columns") if isinstance(table, dict) else None
    return [column for column in listed or [] if isinstance(column, dict) and column.get("name")]


def recorded_state(element: dict[str, Any], plan: dict[str, dict[str, Any]]) -> set[str] | None:
    """Those a written dataset's schema names as `context.state.<name>` columns, so what a record carries is the study's
    to say; None when no such dataset has a schema."""
    names: set[str] | None = None
    for binding in element.get("outputs") or []:
        columns = schema_columns(plan.get(str(binding.get("target"))) or {}, plan)
        if columns is None:
            continue
        names = (names or set()) | {str(column["name"])[len("context.state."):] for column in columns
                                    if str(column["name"]).startswith("context.state.")}
    return names


def record_context(element: dict[str, Any], plan: dict[str, dict[str, Any]], state: dict[str, Any]) -> dict[str, Any]:
    """The subject is the instance the nearest repeating scope around the step is on (`state._meta.instance`), so every
    step of one subject stamps the same number; without one, the step's own visit count. The properties in scope are
    those `recorded_state` names, else all."""
    tree = state.get("state") or {}
    meta = tree.get("_meta") or {}
    scopes: list[str] = []
    scope = str(element.get("id") or "")
    while scope:
        scopes.append(scope)
        scope = str((plan.get(scope) or {}).get("parent") or "")
    held: dict[str, Any] = {}
    for scope in reversed(scopes):  # outward in, so an inner scope shadows an outer one
        held.update(tree.get(scope) or {})
    kept = recorded_state(element, plan)
    if kept is not None:
        held = {name: value for name, value in held.items() if name in kept}
    instances = meta.get("instance") or {}
    around = [*scopes[1:], *pool_participants(scopes[-1], plan)]  # the process's pool is the outermost
    subject = next((instances[scope] for scope in around if scope in instances),
                   (meta.get("reached") or {}).get(element.get("id"), 1))
    return {"subject": subject, "state": held}
