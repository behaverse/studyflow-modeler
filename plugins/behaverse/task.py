"""A Behaverse task as every build's runner reads it: the build that plays it, who answers it, and its trials counted."""

from __future__ import annotations

from typing import Any

from exchange import Exchange, element_process, exchange_flows, message_partners, pool_participants  # the SDK's message flows
from runner import extension  # the runner SDK

STUDYFLOW = "https://w3id.org/studyflow/core"
BEHAVERSE = "https://w3id.org/studyflow/behaverse"
REACHY = "https://w3id.org/studyflow/reachy"
# The build that plays a task naming none.
DEFAULT_BUILD = "assessment-unity"
# The `structureRef`s of the messages a task exchanges: a trial out, and its response back.
TRIAL, RESPONSE = "cognitive:Trial", "cognitive:Response"
STRUCTURES = (TRIAL, RESPONSE)


def behaverse_extension(element: dict[str, Any]) -> dict[str, Any] | None:
    return extension(element, BEHAVERSE, "task")


def simulated_actor_of(element: dict[str, Any]) -> dict[str, Any] | None:
    return extension(element, BEHAVERSE, "simulatedActor")


def build_of(element: dict[str, Any], plan: dict[str, dict[str, Any]]) -> str:
    """The simulated build when the task's trials go to a `behaverse:SimulatedActor`, whatever its `implementation`
    names; else the one it names (`behaverse://assessment-unity@26.10.1`), else the default."""
    if any(simulated_actor_of(plan.get(pool) or {}) for pool in message_partners(element, plan, STRUCTURES)):
        return "simulated"
    reference = implementation_of(element).split("://", 1)[-1]
    return reference.split("#", 1)[0].rsplit("@", 1)[0] or DEFAULT_BUILD


def implementation_of(element: dict[str, Any]) -> str:
    """Another plugin's scheme hands the task to that plugin's runner. A task's `runtime: godot` is already its
    `behaverse://assessment-godot` in the plan."""
    attributes = (behaverse_extension(element) or {}).get("attributes") or {}
    return str(attributes.get("implementation") or (element.get("attributes") or {}).get("implementation") or "")


def answered_by(element: dict[str, Any], plan: dict[str, dict[str, Any]], auto: bool) -> str:
    """`messages`, `internal` (the build's own bot) or `human`; the bot on the band plays inside the build, and any
    other actor needs message flows."""
    flows = exchange_flows(element, plan, STRUCTURES)
    actor = actor_of(element, plan)
    bot = actor["kind"] == "software" and actor["model"] == "behaverse://bot"
    banded = bool(flows) and all(((plan.get(flow) or {}).get("attributes") or {}).get("band") for flow in flows)
    if flows and not (bot and banded):
        return "messages"
    if actor["kind"] in ("", "human"):
        return "internal" if auto else "human"
    if bot:
        return "internal"
    raise ValueError(f"{element.get('id')} is taken by a {actor['kind']} participant, which answers along message flows "
                     "in a local run: draw one carrying each trial out of the task and one bringing the answer back")


EMPTY_ACTOR: dict[str, Any] = {"kind": "", "model": ""}


def actor_of(element: dict[str, Any], plan: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Most explicit first: the receiving band, else a message flow's other end, else the task's own pool. `kind` is
    empty when none names an actor."""
    initiating = (element.get("attributes") or {}).get("initiatingParticipantRef")
    candidates = [p for p in element.get("participants") or [] if p != initiating]
    if not candidates:
        candidates = message_partners(element, plan, STRUCTURES)
    if not candidates:
        candidates = pool_participants(element_process(element, plan), plan)
    for participant_id in candidates:
        for ext in (plan.get(str(participant_id)) or {}).get("extensions") or []:
            attributes = ext.get("attributes") or {}
            if ext.get("namespace") == REACHY and str(ext.get("type", "")).lower() == "robot":
                return {"kind": "robot", "model": ""}
            if ext.get("namespace") == STUDYFLOW and str(ext.get("type", "")).lower() == "actor":
                return {"kind": str(attributes.get("actorType") or "human"), "model": str(attributes.get("implementation") or "")}
    return dict(EMPTY_ACTOR)


class Trials:
    """Filled by `tally`, counted by `block_counts`."""

    def __init__(self) -> None:
        self.shown: set[tuple] = set()         # the trials the build started
        self.answered: set[tuple] = set()      # those it recorded a response for
        self.unanswerable: set[tuple] = set()  # those that took none
        self.blocks: dict[tuple, str] = {}     # each trial's block, by name, when the build names it
        # each `<TASK>.TrialEnd` record's `isAnswered`, `condition` and `isCorrect` (None when it says nothing)
        self.ended: dict[tuple, tuple[bool, str, bool | None]] = {}


def block_counts(trials: Trials) -> list[dict[str, Any]]:
    """In the order played. Data, not policy: which blocks count a study writes in FEEL over this list. The build's
    records are the authority, not the replies, and a burn-in trial never counts."""
    if trials.ended:
        counted = {trial: (was, correct) for trial, (was, condition, correct) in trials.ended.items() if condition != "BurnIn"}
    else:
        counted = {trial: (trial in trials.answered, None)
                   for trial in sorted((trials.shown | trials.answered) - trials.unanswerable, key=str)}
    order = {name: place for place, name in enumerate(dict.fromkeys(trials.blocks.values()))}
    blocks: dict[str | None, dict[str, Any]] = {}
    for trial in sorted(counted, key=lambda trial: order.get(trials.blocks.get(trial), len(order))):
        was, correct = counted[trial]
        name = trials.blocks.get(trial)
        block = blocks.setdefault(name, {"block": name, "trials": 0, "answered": 0, "unanswered": 0, "correct": 0})
        block["trials"] += 1
        block["answered" if was else "unanswered"] += 1
        if block["correct"] is not None:
            block["correct"] = None if correct is None else block["correct"] + bool(correct)
    return list(blocks.values())


def answer_of(exchange: Exchange, trial: dict[str, Any]) -> dict[str, Any]:
    """`Response` is None when no answer names an option within the window; the build's request id is the message's id."""
    request = str(trial.get("RequestId") or "")
    options = [str(option) for option in trial.get("ResponseOptions") or []]
    content = {key: value for key, value in trial.items() if key != "RequestId" and value is not None}
    choice = exchange.ask(content, request, options, float(trial.get("MaxResponseTime") or 0))
    return {"Response": choice, "Agent": exchange.partner}


def tally(trials: Trials, event: dict[str, Any]) -> None:
    """The markers are the BDM envelope's, not an instrument's event names; a `<TASK>.TrialEnd` with `result.isAnswered`
    is the build's own record of the trial (the battery contract)."""
    context = event.get("trialContext") or {}
    kinds = context.get("types") or []
    trial = ((context.get("block") or {}).get("id"), (context.get("trial") or {}).get("id"))
    if trial[1] is None:
        return
    result = event.get("result") or {}
    if (context.get("block") or {}).get("name"):
        trials.blocks[trial] = str(context["block"]["name"])
    if str((event.get("object") or {}).get("name") or "").endswith(".TrialEnd") and isinstance(result.get("isAnswered"), bool):
        correct = result.get("isCorrect")
        trials.ended[trial] = (result["isAnswered"], str(context.get("condition") or ""), correct if isinstance(correct, bool) else None)
    if "TrialStart" in kinds:
        trials.shown.add(trial)
    if "Click" in kinds or ("TrialEnd" in kinds and result.get("responseTime") is not None):
        trials.answered.add(trial)
    streams = result.get("streamResults") or []
    disabled = [isinstance(stream, dict) and stream.get("userResponseType") == "BurnInDisabled" for stream in streams]
    if "TrialEnd" in kinds and disabled and all(disabled):
        trials.unanswerable.add(trial)
