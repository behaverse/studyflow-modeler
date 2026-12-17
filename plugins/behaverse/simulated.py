"""The simulated Behaverse build and actor that `local.py` hands to (SKILL.md beside this file).

They share the Unity build's payload checks, and the block counts, exchange and records of every build (task.py), so a
study is refused, run and scored by one rule on both.
"""

from __future__ import annotations

import json
import random
import re
import time
from typing import Any, Callable

import yaml

from exchange import exchange_of, open_records, record_context  # the SDK
from runner import Cancelled, fill  # the runner SDK
from task import STRUCTURES, Trials, answer_of, block_counts, simulated_actor_of, tally  # beside this file
from unity import task_payload

# The keys a block may have beside its `Parameters`; anything else would change the trials in a way this build does not.
BLOCK_KEYS = {"Name", "Parameters", "Trials", "TrialOrder", "ExitRules", "MinAccuracyRequired", "MaxRepeats", "Adapt",
              "Description", "RulesName"}
# How often a failed block is played again, unless it says (the build's `BlockMaxRepeats`).
MAX_REPEATS = 2
ENUMS = {"Congruency": ["Congruent", "Incongruent", "Neutral"], "CorrectButton": ["Left", "Right"]}

# `window` is the protocol's seconds to answer, read when sent; `condition` and `correct` are as the build scores them.
Trial = dict[str, Any]


class Block:
    def __init__(self, name: str, definition: dict[str, Any]) -> None:
        unknown = sorted(set(definition) - BLOCK_KEYS)
        if unknown:
            raise ValueError(f"block {name}: the simulated build does not play {', '.join(unknown)}")
        if definition.get("Adapt"):
            raise ValueError(f"block {name}: the simulated build does not adapt a block (Adapt)")
        self.name, self.definition = name, definition
        self.parameters: dict[str, Any] = definition.get("Parameters") or {}
        self.index = 0  # the build's `gameBlockIndex`, from 1

    def need(self, key: str, parameters: dict[str, Any] | None = None) -> Any:
        """A parameter the build cannot play the block without, written inline in the study's Parameters."""
        value = (parameters if parameters is not None else self.parameters).get(key)
        if value is None:
            raise ValueError(f"block {self.name}: the simulated build needs {key} in the block's Parameters, written "
                             "inline: it has no copy of the build's own")
        return referred(value, self.parameters)

    def options(self) -> list[str]:
        """Match and NonMatch: every trial takes an answer, which is how an external responder is asked."""
        if self.need("UseNonMatchButton") is not True:
            raise ValueError(f"block {self.name}: UseNonMatchButton false: the simulated build plays with the NonMatch "
                             "button, so that every trial takes an answer")
        return ["Match", "NonMatch"]


def referred(value: Any, parameters: dict[str, Any]) -> Any:
    """A `{Reference: Name}` value is the block's parameter of that name, as the build reads it."""
    if isinstance(value, dict) and set(value) == {"Reference"}:
        return parameters.get(value["Reference"])
    return value


def merged(base: dict[str, Any], over: dict[str, Any]) -> dict[str, Any]:
    """`over` merged into `base`, mapping by mapping, as the build merges a timeline's entry over the block it names."""
    out = dict(base)
    for key, value in over.items():
        out[key] = merged(out[key], value) if isinstance(value, dict) and isinstance(out.get(key), dict) else value
    return out


class Page:
    """A page of instructions or a break: the build counts it among its blocks, so it takes a block id."""

    def __init__(self, entry: dict[str, Any]) -> None:
        self.again = "Instructions" in entry and bool(entry.get("ShowAgainOnNextBlockFailure"))


# The kind of a timeline's entry, by the first of these keys it has, as the build reads it.
ENTRY_KEYS = ("Instructions", "Blocks", "Name", "WaitMessage", "Timeline")


def timeline_of(parameters: dict[str, Any], timeline: str, within: tuple[str, ...] = ()) -> list[Block | Page]:
    """A group's `Blocks` and another timeline's entries play in its place; a block (`Name`) is merged over its
    definition under `Blocks`."""
    definition = (parameters.get("Timelines") or {}).get(timeline)
    if not isinstance(definition, dict):
        raise ValueError(f"the simulated build plays a timeline the Parameters wired into the task define under Timelines, "
                         f"and {timeline} is not one: it has no copy of the build's own")
    if timeline in within:
        raise ValueError(f"timeline {timeline} plays itself, through {' > '.join(within)}")
    named, entries = parameters.get("Blocks") or {}, []

    def read(items: list[Any]) -> None:
        for entry in items:
            kind = next((key for key in ENTRY_KEYS if isinstance(entry, dict) and key in entry), None)
            if kind == "Blocks":
                read(entry["Blocks"] or [])
            elif kind == "Timeline":
                entries.extend(timeline_of(parameters, str(entry["Timeline"]), (*within, timeline)))
            elif kind == "Name":
                entries.append(Block(str(entry["Name"]), merged(named.get(entry["Name"]) or {}, entry)))
            elif kind:
                entries.append(Page(entry))
            else:
                raise ValueError(f"timeline {timeline}: {entry!r} is none of the entries the build plays "
                                 f"({', '.join(ENTRY_KEYS)})")

    read(definition.get("Blocks") or [])
    for index, block in enumerate((entry for entry in entries if isinstance(entry, Block)), 1):
        block.index = index
    return entries


def ordered(value: Any, key: str) -> list[Any]:
    """`{Sequence: {Type: Ordered, Values: [...]}}`, a list, or one value repeated."""
    if isinstance(value, dict) and "Sequence" in value:
        sequence = value["Sequence"]
        if sequence.get("Type") != "Ordered":
            raise ValueError(f"{key}: the simulated build plays Ordered sequences here, not {sequence.get('Type')}")
        return list(sequence.get("Values") or [])
    return value if isinstance(value, list) else [value]


def window(block: Block, index: int, *keys: str) -> float:
    """The protocol's window to answer trial `index`: the sum of `keys`, each a number or an ordered sequence of them."""
    total = 0.0
    for key in keys:
        values = ordered(block.need(key), f"block {block.name}: {key}")
        total += float(values[index % len(values)])
    return total


# --- the trials of a block, per instrument ---

def regex(block: Block, _draw: random.Random) -> list[Trial]:
    """The AX-CPT (`RE`): a negative `ItemSequence` value `v` is a distractor, letter `-v - 1`; the other letters
    alternate cue and probe."""
    if block.need("StimulusType") != "UpperCaseLetters":
        raise ValueError(f"block {block.name}: StimulusType {block.parameters['StimulusType']}: the simulated build shows UpperCaseLetters")
    patterns = ordered(block.need("ResponsePatterns"), f"block {block.name}: ResponsePatterns")
    if len(patterns) != 1 or not (isinstance(patterns[0], str) and len(patterns[0]) == 2 and patterns[0].isalpha()):
        raise ValueError(f"block {block.name}: ResponsePatterns {patterns}: the simulated build plays one pattern of two letters, as [AX]")
    cue, probe = patterns[0].upper()
    items = ordered(block.need("ItemSequence"), f"block {block.name}: ItemSequence")
    options, stream, trials = block.options(), [], []
    # An outside responder's own window, else the letter's duration, as the build gives it.
    timed = ("response_window_duration",) if block.parameters.get("response_window_duration") else ("stimulus_duration", "InterStimulusInterval")
    for index in range(int(block.parameters.get("SequenceLength") or len(items))):
        value = int(items[index % len(items)])
        distractor = value < 0
        letter = chr(ord("A") + (-value - 1 if distractor else value))
        if not distractor:
            stream.append(letter)
        match = not distractor and stream[-2:] == [cue, probe]
        condition = "Distractor" if distractor else "Cue" if len(stream) % 2 else \
            ("A" if stream[-2] == cue else "B") + ("X" if stream[-1] == probe else "Y")
        colour = block.need("DistractorColor" if distractor else "StimulusColor")
        trials.append({"Stimulus": {"Letter": letter, "Color": str(colour).upper(), "IsDistractor": distractor},
                       "ResponseOptions": options, "condition": condition, "correct": "Match" if match else "NonMatch",
                       "window": lambda i=index: window(block, i, *timed)})
    return trials


def which_one(block: Block, draw: random.Random) -> list[Trial]:
    """The Simon task (`WO`): each `Trials` cell `ItemOccurrences` times in a seeded order, else as many trials as a
    `Trials` exit rule says."""
    for key, wanted in (("PrimaryFeature", "Color"), ("SecondaryFeature", "Position")):
        if block.need(key) != wanted:
            raise ValueError(f"block {block.name}: {key} {block.parameters[key]}: the simulated build plays the Simon task, {key} {wanted}")
    colours = block.need("ButtonColors")
    if not (isinstance(colours, list) and len(colours) == 2):
        raise ValueError(f"block {block.name}: ButtonColors {colours}: the Simon task has two buttons of two colours")
    symbols = block.parameters.get("ButtonSymbols") or "Disk"
    symbols = symbols if isinstance(symbols, list) else [symbols, symbols]
    buttons = [{"position": side, "symbol": str(symbols[i]), "color": str(colours[i]).upper()} for i, side in enumerate(("Left", "Right"))]
    cells = [dict(cell.get("Parameters") or {}) for cell in block.definition.get("Trials") or []]
    if cells:
        order = block.definition.get("TrialOrder") or {}
        if not isinstance(order, dict) or order.get("Replacement", "WithoutInBlock") != "WithoutInBlock":
            raise ValueError(f"block {block.name}: TrialOrder {order}: the simulated build deals cells WithoutInBlock")
        cells = cells * int(order.get("ItemOccurrences") or 1)
        draw.shuffle(cells)
    else:
        cells = [{} for _ in range(trial_limit(block) or 0)]
        if not cells:
            raise ValueError(f"block {block.name}: no Trials cells and no Trials exit rule, so the simulated build has no trial count")
    trials = []
    for cell in cells:
        parameters = {**block.parameters, **cell}
        congruency, correct = (drawn(block, parameters, key, draw) for key in ("Congruency", "CorrectButton"))
        other = "Right" if correct == "Left" else "Left"
        position = {"Congruent": correct, "Incongruent": other, "Neutral": "Center"}[congruency]
        target = {**buttons[correct == "Right"], "position": position}  # the correct button's disk, where it shows
        trials.append({"Stimulus": {"Target": target, "Buttons": buttons,
                                    "NeutralSymbol": str(parameters.get("NeutralSymbol") or symbols[0]),
                                    "NeutralColor": str(parameters.get("NeutralColor") or "#FFFFFF").upper()},
                       "ResponseOptions": ["Left", "Right"], "condition": congruency, "correct": correct,
                       "window": lambda p=parameters: float(block.need("response_window_duration", p))})
    return trials


def drawn(block: Block, parameters: dict[str, Any], key: str, draw: random.Random) -> str:
    """A cell's value of `key`, or one drawn from `{Distribution: {Type: Uniform}}` over the values it can take."""
    value = block.need(key, parameters)
    if isinstance(value, dict):
        if value != {"Distribution": {"Type": "Uniform"}}:
            raise ValueError(f"block {block.name}: {key} {value}: the simulated build draws from a Uniform distribution only")
        return draw.choice(ENUMS[key])
    if value not in ENUMS[key]:
        raise ValueError(f"block {block.name}: {key} {value}: one of {', '.join(ENUMS[key])}")
    return str(value)


def nback(block: Block, draw: random.Random) -> list[Trial]:
    """The N-back (`NB`): a stream the build would generate (`Type: NBack`) is drawn from the run's seed; the first
    `NValue` digits are a burn-in, sent so the responder sees every digit, never scored."""
    n = int(block.need("NValue"))
    streams = block.need("Streams")
    if not (isinstance(streams, list) and len(streams) == 1):
        raise ValueError(f"block {block.name}: Streams: the simulated build plays one stream")
    value = (streams[0] or {}).get("StimulusValue") or {}
    sequence = {key: referred(item, block.parameters) for key, item in (value.get("Sequence") or {}).items()}
    if sequence.get("Type") == "NBack":
        size = int(referred(sequence.get("StreamSize"), block.parameters) or block.need("StreamSize"))
        digits = generated(n, size, int(sequence.get("FeatureValuesCount") or 9), int(sequence.get("MatchCount") or 0), draw)
    else:
        digits = ordered({"Sequence": sequence}, f"block {block.name}: Streams StimulusValue")
        digits = [digits[i % len(digits)] for i in range(int(block.parameters.get("StreamSize") or len(digits)))]
    paced = bool(block.parameters.get("PlayerPaced"))
    options, trials = block.options(), []
    for index, digit in enumerate(digits):
        match = index >= n and digit == digits[index - n]
        trials.append({"Stimulus": {"Value": str(digit), "Load": n}, "ResponseOptions": options, "load": n,
                       "condition": "BurnIn" if index < n else "Match" if match else "NonMatch",
                       "correct": "Match" if match else "NonMatch",  # a burn-in digit has none before it to match
                       "window": (lambda: window(block, 0, "response_window_duration")) if paced else
                                 (lambda i=index: window(block, i, "stimulus_duration", "InterStimulusInterval"))})
    return trials


def generated(n: int, size: int, values: int, matches: int, draw: random.Random) -> list[int]:
    """`size` digits from 1 to `values`, exactly `matches` of them the digit `n` before them, at seeded places."""
    if matches > size - n:
        raise ValueError(f"an N-back stream of {size} digits at {n} back holds at most {size - n} matches, not {matches}")
    places = set(draw.sample(range(n, size), matches))
    digits: list[int] = []
    for index in range(size):
        before = digits[index - n] if index >= n else None
        digits.append(before if index in places else draw.choice([d for d in range(1, values + 1) if d != before]))
    return digits


INSTRUMENTS: dict[str, Callable[[Block, random.Random], list[Trial]]] = {"RE": regex, "WO": which_one, "NB": nback}


# --- the block's course: exit rules, a failed block played again ---

def trial_limit(block: Block) -> int | None:
    """The trial count a `{Trials: n}` exit rule (of every trial, ending the block) sets, if any."""
    return next((int(rule["Trials"]) for rule in exit_rules(block)
                 if rule.get("Type", "All") == "All" and not rule.get("Consecutive")), None)


def exit_rules(block: Block) -> list[dict[str, Any]]:
    """A `Time` rule is left out: nothing here takes time."""
    rules = []
    for rule in block.definition.get("ExitRules") or []:
        if "Time" in rule:
            continue
        if "Trials" not in rule or rule.get("Action", "EndBlock") not in ("EndBlock", "FailBlock"):
            raise ValueError(f"block {block.name}: ExitRules {rule}: the simulated build applies Trials rules that "
                             "end or fail the block, and Time rules not at all")
        rules.append(rule)
    return rules


def fired(rule: dict[str, Any], outcomes: list[bool]) -> bool:
    """So many trials, successes or failures, in all or in a row."""
    kind, count = rule.get("Type", "All"), int(rule["Trials"])
    if kind == "All":
        return len(outcomes) >= count
    wanted = kind == "Successes"
    if rule.get("Consecutive"):
        run = len(outcomes) - next((i + 1 for i in range(len(outcomes) - 1, -1, -1) if outcomes[i] != wanted), 0)
        return run >= count
    return outcomes.count(wanted) >= count


# --- one task, played ---

def trials_of(scene: str, block: Block, seed: Any, step: Any, attempt: int, external: float) -> list[Trial]:
    """Seeded by the run, step and block, so every subject meets the same trials; the window sent is `external`
    (`Bot.MaxExternalResponseTime`) when given, else the protocol's."""
    trials = INSTRUMENTS[scene](block, random.Random(f"{seed}:{step.id}:{block.name}:{attempt}"))[:trial_limit(block)]
    for trial in trials:
        trial["MaxResponseTime"] = external or trial.pop("window")()
    return trials


class Session:
    def __init__(self, step: Any, scene: str, task: dict[str, Any], exchange: Any, file: Any, context: dict[str, Any]) -> None:
        self.step, self.scene, self.task, self.exchange, self.file, self.context = step, scene, task, exchange, file, context
        self.recorded = Trials()
        # The build's ids: a page and a repeat take a `block.id` too.
        self.block_id = self.trial_id = 0
        # Blocks of trials played, repeats too: it names the request ids a simulated actor's draws are seeded by.
        self.played = 0

    def write(self, name: str, **trial_context: Any) -> None:
        """A record as the build sends one, with the runner's stamp (`context`)."""
        result = trial_context.pop("result", None)
        event = {"object": {"name": f"{self.scene}.{name}"}, "trialContext": {"task": self.task, **trial_context},
                 **({"result": result} if result else {})}
        tally(self.recorded, event)
        self.file.write(json.dumps({**event, "context": self.context}, separators=(",", ":")) + "\n")

    def page(self) -> None:
        """Nothing to answer or record, but a block id taken."""
        self.block_id += 1

    def block(self, block: Block, trials: list[Trial]) -> bool:
        """Whether the block failed (FailBlock, or under MinAccuracyRequired); a burn-in trial is recorded, never scored."""
        self.played += 1
        self.block_id += 1
        rules, outcomes = exit_rules(block), []
        for index, trial in enumerate(trials):
            if self.step.cancelled:
                raise Cancelled(f"{self.step.id} was stopped")
            request = f"{self.step.id}.{self.context['subject']}.{self.played}.{index}"  # the subject's own: never shared
            started = time.monotonic()
            reply = answer_of(self.exchange, {"RequestId": request, "TrialIndex": index, "Stimulus": trial["Stimulus"],
                                              "ResponseOptions": trial["ResponseOptions"],
                                              "MaxResponseTime": trial["MaxResponseTime"], "Scene": self.scene})
            response = reply.get("Response")
            scored = trial["condition"] != "BurnIn"
            correct = response is not None and response == trial["correct"]
            self.trial_id += 1
            self.write("TrialEnd", block={"id": self.block_id, "name": block.name, "gameBlockIndex": block.index},
                       trial={"id": self.trial_id, "indexInBlock": index + 1},
                       condition=trial["condition"], **({"load": trial["load"]} if "load" in trial else {}),
                       types=["TaskEvent", "BlockEvent", "TrialEvent", "TrialEnd"],
                       result={"isAnswered": response is not None, "isCorrect": correct if scored else None, "response": response,
                               "responseTime": round(time.monotonic() - started, 3) if response is not None else None})
            if scored:
                outcomes.append(correct)
            held = [rule for rule in rules if fired(rule, outcomes)]
            if held:
                return any(rule.get("Action") == "FailBlock" for rule in held)
        required = block.definition.get("MinAccuracyRequired")
        return required is not None and bool(outcomes) and sum(outcomes) / len(outcomes) < float(required)


def check(_args: Any) -> None:
    """It needs no build."""


def play(step: Any, _args: Any = None) -> dict[str, Any]:
    """The result has the Unity build's shape. Every block is read before the first trial, so what cannot be played
    stops the task before it starts."""
    element, plan, state = step.element, step.elements, step.values
    payload = task_payload(element, plan=plan, resolved=step.attributes)
    scene, name = payload["scene"], payload["timeline"]
    if scene not in INSTRUMENTS:
        raise ValueError(f"behaverse:Task {element['id']!r}: the simulated build plays {', '.join(INSTRUMENTS)}, not {scene}")
    # Read as the study writes them, BDM's names and all: the payload has been checked, and is the Unity build's.
    parameters = element.get("parameters") or {}
    entries = timeline_of(parameters, name)
    blocks = [entry for entry in entries if isinstance(entry, Block)]
    # `Bot:` is how the Unity build's bot plays; of it, only the window an external responder is given applies here.
    external = float(((parameters.get("Bot") or {}).get("MaxExternalResponseTime")) or 0)
    seed = parameters.get("run_seed", step.seed)
    first = iter([trials_of(scene, block, seed, step, 0, external) for block in blocks])

    exchange = exchange_of(step, STRUCTURES)  # build_of chose this build for the simulated actor it talks to
    events = open_records(step)
    with events.open("a") as file:
        # The plan holds the study's seed as text; the build records a task's seed as a number.
        recorded = int(seed) if str(seed).lstrip("-").isdigit() else 0
        session = Session(step, scene, {"id": scene, "timelineName": name, "seed": recorded}, exchange, file,
                          record_context(element, plan, state))
        session.write("TaskStart", types=["TaskEvent", "TaskStart"])
        for place, entry in enumerate(entries):
            if isinstance(entry, Page):
                session.page()
                continue
            # A failed block is played again, freshly drawn, up to its repeats, after the pages right before it that
            # say to show them again.
            again = 0
            while again < place and isinstance(entries[place - again - 1], Page) and entries[place - again - 1].again:
                again += 1
            trials = next(first)
            for attempt in range(1 + int(entry.definition.get("MaxRepeats", MAX_REPEATS))):
                if attempt:
                    for _ in range(again):
                        session.page()
                    trials = trials_of(scene, entry, seed, step, attempt, external)
                if not session.block(entry, trials):
                    break
        session.write("TaskEnd", types=["TaskEvent", "TaskEnd"])
    answered = sum(was for was, _condition, _correct in session.recorded.ended.values())
    print(f"□ {element.get('name') or element['id']}: {scene} / {name} on the simulated build, {answered} trials answered", flush=True)
    return {"TaskId": scene, "TimelineId": name, "IsCompleted": True, "trials": answered,
            "blocks": block_counts(session.recorded), "events": str(events)}


# --- the simulated actor ---

# What each conversation has shown of the block: the build sends a letter or digit alone, answered against those before.
MEMORY: dict[str, dict[str, Any]] = {}


def rng(*key: Any) -> random.Random:
    return random.Random(":".join(str(part) for part in key))


# The arrows a flanker trial shows, by the side each points to: as text, and as the unicode arrows a screen may use.
ARROWS = {"<": "left", ">": "right", "\u2190": "left", "\u2192": "right"}


def flanker_arrows(stimulus: Any) -> list[str] | None:
    """The sides five arrows of text point to, left to right, when the stimulus is that and nothing else."""
    if not isinstance(stimulus, str):
        return None
    text = "".join(stimulus.split())
    return [ARROWS[c] for c in text] if len(text) == 5 and all(c in ARROWS for c in text) else None


def perceived(trial: dict[str, Any], memory: dict[str, Any]) -> dict[str, Any]:
    """What a person reads from a trial, never the build's own key; text of one letter or five arrows is a jsPsych screen.
    `memory` keeps what the block has shown, and a `TrialIndex` out of sequence starts a block."""
    stimulus = trial.get("Stimulus")
    options = [str(option) for option in trial.get("ResponseOptions") or []]
    arrows = flanker_arrows(stimulus)
    if arrows:
        middle = arrows[2]
        return {"instrument": "FL", "condition": "Congruent" if len(set(arrows)) == 1 else "Incongruent",
                "correct": next((choice for choice in options if choice.lower() == middle), None)}
    if isinstance(stimulus, str) and len(stimulus.strip()) == 1 and stimulus.strip().isalpha():
        stimulus = {"Letter": stimulus.strip()}
    stimulus = stimulus if isinstance(stimulus, dict) else {}
    index = int(trial.get("TrialIndex") or 0)
    if memory.get("index") is None or index != memory["index"] + 1:
        memory["stream"] = []
    memory["index"], stream = index, memory.setdefault("stream", [])

    def option(word: str) -> str | None:
        return next((choice for choice in options if choice.lower().replace("-", "") == word), None)

    if "Target" in stimulus:
        target = stimulus.get("Target") or {}
        correct = next((str(button.get("position")) for button in stimulus.get("Buttons") or []
                        if button.get("color") == target.get("color")), None)
        side = str(target.get("position"))
        return {"instrument": "WO", "correct": correct,
                "condition": "Congruent" if side == correct else "Incongruent" if side in options else "Neutral"}
    if "Letter" in stimulus:
        if stimulus.get("IsDistractor"):
            return {"instrument": "RE", "condition": "Distractor", "correct": option("nonmatch")}
        stream.append(str(stimulus["Letter"]).upper())
        condition = "Cue" if len(stream) % 2 else ("A" if stream[-2] == "A" else "B") + ("X" if stream[-1] == "X" else "Y")
        return {"instrument": "RE", "condition": condition, "correct": option("match" if stream[-2:] == ["A", "X"] else "nonmatch")}
    load = int(stimulus.get("Load") or 1)
    before = stream[-load] if len(stream) >= load else None
    stream.append(stimulus.get("Value"))
    return {"instrument": "NB", "condition": "BurnIn" if before is None else f"{load}-back",
            "correct": option("match" if before is not None and before == stimulus.get("Value") else "nonmatch")}


def written_out(message: dict[str, Any], plan: dict[str, Any], values: dict[str, Any]) -> dict[str, Any]:
    """Writes out each prompt the message names by id alone (a null under its id) from its `template`, filled from the
    asking step's scope, as a model's runner does."""
    content = message.get("content")
    if not isinstance(content, dict):
        return message
    elements = plan.get("elements") or {}
    asker = str(((elements.get(str(message.get("flow"))) or {}).get("attributes") or {}).get("sourceRef") or "")

    def template(key: str) -> str | None:
        return next((str(ext["attributes"]["template"]) for ext in (elements.get(key) or {}).get("extensions") or []
                     if (ext.get("attributes") or {}).get("template")), None)
    return {**message, "content": {key: fill(template(key), asker, values, plan) if value is None and template(key) else value
                                   for key, value in content.items()}}


class SimulatedActor:
    """What the study plants on a `behaverse:SimulatedActor` pool (SKILL.md)."""

    def __init__(self, attributes: dict[str, Any]) -> None:
        self.accuracy = yaml.safe_load(str(attributes.get("accuracy") or "")) or {}
        self.absent = {str(step): float(share) for step, share in (yaml.safe_load(str(attributes.get("absent") or "")) or {}).items()}
        self.prompted = {re.compile(rf"^\s*{re.escape(str(key))}", re.MULTILINE): table
                         for key, table in (yaml.safe_load(str(attributes.get("prompted") or "")) or {}).items()}
        self.remembering = yaml.safe_load(str(attributes.get("remembering") or "")) or {}
        self.miss_rate = float(attributes.get("missRate") or 0)

    def probability(self, instrument: str, condition: str, texts: list[str], remembers: bool = False) -> float:
        """The first table that names the instrument and condition: `remembering`, a `prompted` one a text calls up,
        `accuracy`, else its `default`."""
        held = (self.remembering.get(instrument) or {}).get(condition) if remembers else None
        if held is not None:
            return float(held)
        for marker, table in self.prompted.items():
            if any(marker.search(text) for text in texts):
                held = ((table or {}).get(instrument) or {}).get(condition)
                if held is not None:
                    return float(held)
        held = (self.accuracy.get(instrument) or {}).get(condition)
        return float(held if held is not None else self.accuracy.get("default", 0))


def absent(actor: SimulatedActor, seed: Any, asker: dict[str, Any] | None) -> bool:
    """Drawn once per subject and step from the run's seed, so a re-run draws the same subjects."""
    asker = asker or {}
    share = actor.absent.get(str(asker.get("step") or ""), 0.0)
    return share > 0 and rng(seed, "absent", asker.get("id"), asker.get("step")).random() < share


def answer(actor: SimulatedActor, seed: Any, message: dict[str, Any], memory: dict[str, Any] | None = None,
           remembers: bool = False) -> str:
    """A trial answered right with the planted probability, or an instruction confirmed (`READY`); seeded by the run's
    seed and the message's id, so a run repeats exactly."""
    content = message.get("content")
    values = list(content.values()) if isinstance(content, dict) else [content]
    trial = next((value for value in values if isinstance(value, dict) and value.get("ResponseOptions")), None)
    if trial is None and isinstance(content, dict) and content.get("ResponseOptions"):
        trial = content
    if trial is None:
        return "READY"
    truth = perceived(trial, memory if memory is not None else {})
    draw = rng(seed, message.get("id"))
    if draw.random() < actor.miss_rate:
        return "I am not sure."
    options = [str(option) for option in trial["ResponseOptions"]]
    wrong = [option for option in options if option != truth["correct"]]
    texts = [value for value in values if isinstance(value, str)]
    right = draw.random() < actor.probability(truth["instrument"], truth["condition"], texts, remembers)
    return truth["correct"] if right or not wrong else draw.choice(wrong)


def take(step: Any) -> str | None:
    """Answered, or left unanswered when the actor is absent for the subject at the step asking."""
    element = step.element
    attributes = (simulated_actor_of(element) or {}).get("attributes") or {}
    step.note(actor=str(attributes.get("implementation") or "behaverse://simulated-actor"))
    actor = SimulatedActor(attributes)
    if absent(actor, step.seed, step.asker):
        step.note(absent=True)
        step.no_reply()
        return None
    memory = MEMORY.setdefault(str((step.conversation or {}).get("id") or ""), {})
    return answer(actor, step.seed, written_out(step.message or {}, step.plan, step.values), memory, bool(step.conversation))
