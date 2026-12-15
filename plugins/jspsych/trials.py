"""A jsPsych trial as the study's actor is sent it and as the run records it (SKILL.md beside this file, "In a local run").

What `local.py` decides apart from the walk, the page and the network.
"""

from __future__ import annotations

from html.parser import HTMLParser
from typing import Any

UNPKG = "https://unpkg.com"
BUILD = "dist/index.browser.min.js"
# jsPsych 8 runs the 2.x plugins; the stage page is written against 8 alone, though the browser runtime plays 7 too.
PLUGIN_MAJOR = {"8": "2"}
# The keys a timeline node holds for the timeline, not for its trials (`browser/trial.ts`, `TIMELINE_KEYS`).
TIMELINE_KEYS = frozenset({"timeline_variables", "randomize_order", "repetitions", "sample", "conditional_function", "loop_function"})
# Top-level Parameters the runner reads and never hands jsPsych.
RUNNER_KEYS = ("ResponseOptions", "Bot")
# Seconds for a trial with no `trial_duration` and no deadline in the task settings, as the SDK's `exchange.WAIT`.
WAIT = 30.0
# The types a trial's record gives itself, as a record of the Behaverse Data Model does (`record_of`).
TYPES = ["TaskEvent", "BlockEvent", "TrialEvent", "TrialEnd"]


def builds_of(implementation: str) -> dict[str, Any]:
    """Read as the browser runtime's `trialOf` (`browser/trial.ts`) reads the reference."""
    scheme, _, rest = str(implementation or "").partition("://")
    plugin, _, version = rest.partition("@")
    if scheme != "jspsych" or not plugin:
        raise ValueError(f"{implementation!r} is no jspsych://<plugin>@<version> reference")
    if not version:
        raise ValueError(f"{implementation!r} names no jsPsych version: write jspsych://{plugin}@8")
    major = PLUGIN_MAJOR.get(version.split(".")[0])
    if major is None:
        raise ValueError(f"jsPsych {version} is not one the local runner plays ({', '.join(PLUGIN_MAJOR)}); "
                         "the browser runtime plays 7 too")
    name = plugin.removeprefix("plugin-")
    return {
        "plugin": name,
        "version": version,
        "core": {"package": "jspsych", "version": version, "file": BUILD},
        "script": {"package": f"@jspsych/plugin-{name}", "version": major, "file": BUILD},
        "global": "jsPsych" + "".join(word[:1].upper() + word[1:] for word in name.split("-")),
    }


def unpkg(build: dict[str, str]) -> str:
    """The address unpkg serves a build at, the one the browser runtime loads."""
    return f"{UNPKG}/{build['package']}@{build['version']}/{build['file']}"


def played(parameters: dict[str, Any]) -> dict[str, Any]:
    """The plan merges every Parameters wired into a step, so the protocol and the task settings are told apart by key."""
    return {key: value for key, value in parameters.items() if key not in RUNNER_KEYS}


def external_deadline(parameters: dict[str, Any], element_id: str) -> float | None:
    """`Bot.MaxExternalResponseTime`, which the Behaverse build reads too, so one settings object serves both. At the top
    of the Parameters it would reach jsPsych as a trial parameter, so it is refused there."""
    if "MaxExternalResponseTime" in parameters:
        raise ValueError(f"{element_id}: MaxExternalResponseTime is a task setting, not jsPsych's: write it under Bot:, as "
                         "the settings a study wires into its Behaverse tasks do")
    bot = parameters.get("Bot")
    seconds = bot.get("MaxExternalResponseTime") if isinstance(bot, dict) else None
    if seconds is None:
        return None
    if isinstance(seconds, bool) or not isinstance(seconds, (int, float)) or seconds < 0:
        raise ValueError(f"{element_id}: Bot.MaxExternalResponseTime is the seconds the actor has for each trial; got {seconds!r}")
    return float(seconds) if seconds > 0 else None


def deadline_of(parameters: dict[str, Any], external: float | None) -> float:
    """The task settings', else the trial's `trial_duration`, else `WAIT`."""
    if external:
        return external
    window = parameters.get("trial_duration")
    return window / 1000 if isinstance(window, (int, float)) and not isinstance(window, bool) and window > 0 else WAIT


def timeline_of(plugin: Any, parameters: dict[str, Any]) -> dict[str, Any]:
    """By the browser runtime's rule (`timelineOf`, `browser/trial.ts`). A variable is `{"timelineVariable": name}`
    wherever written, which the stage page makes jsPsych's own."""
    trial: dict[str, Any] = {"type": plugin}
    around: dict[str, Any] = {}
    for key, value in parameters.items():
        (around if key in TIMELINE_KEYS or key == "timeline" else trial)[key] = value
    nested = around.pop("timeline", None)
    if isinstance(nested, list) and nested:
        return {**around, "timeline": [node_of(node, trial) for node in nested]}
    variables = around.get("timeline_variables")
    if not isinstance(variables, list) or not variables:
        return trial
    for name in variables[0]:
        if name not in trial:
            trial[name] = {"timelineVariable": name}
    return {**around, "timeline": [trial]}


def node_of(node: Any, trial: dict[str, Any]) -> Any:
    """A node of a written timeline: a timeline of its own nodes, or a trial over the Parameters' `trial`."""
    if isinstance(node, dict) and isinstance(node.get("timeline"), list):
        return {**node, "timeline": [node_of(child, trial) for child in node["timeline"]]}
    return {**trial, **node} if isinstance(node, dict) else node


def variable_names(parameters: dict[str, Any]) -> list[str]:
    """The names of the timeline variables, every row's at every level of the timeline, in the order they first appear."""
    names: list[str] = []
    for row in parameters.get("timeline_variables") or []:
        names += [name for name in (row if isinstance(row, dict) else {}) if name not in names]
    for node in parameters.get("timeline") or []:
        if isinstance(node, dict):
            names += [name for name in variable_names(node) if name not in names]
    return names


def field(name: str, variables: dict[str, Any], data: dict[str, Any]) -> Any:
    """Its timeline variable, else the field of its `data`."""
    value = variables.get(name)
    return value if value is not None else data.get(name)


def response_options(parameters: dict[str, Any], element_id: str) -> dict[str, str] | None:
    """Each option by label, with the key or button it presses (`{Match: f, NonMatch: j}`); without it, the trial's own
    `choices` are the options."""
    options = parameters.get("ResponseOptions")
    if options is None:
        return None
    if not isinstance(options, dict) or not options or not all(isinstance(label, str) and label and isinstance(choice, str)
                                                                 and choice for label, choice in options.items()):
        raise ValueError(f"{element_id}: ResponseOptions maps each option the actor is offered to the key it presses, "
                         f"as {{Match: f, NonMatch: j}}; got {options!r}")
    choices = parameters.get("choices")
    if isinstance(choices, list):
        listed = {str(choice).lower() for choice in choices}
        unlisted = [f"{label}: {choice}" for label, choice in options.items() if choice.lower() not in listed]
        if unlisted:
            raise ValueError(f"{element_id}: ResponseOptions names what its choices {choices} do not list ({', '.join(unlisted)})")
    return options


def offered(choices: Any, keys: bool, mapping: dict[str, str] | None) -> dict[str, Any]:
    """Each with the response it makes in jsPsych's data: a key as `choices` spell it, or a button's place. A trial that
    lists no choices (`NO_KEYS`, `ALL_KEYS`) offers nothing."""
    if not isinstance(choices, list) or not choices or not all(isinstance(choice, str) for choice in choices):
        return {}
    if mapping is None:
        return {choice: choice if keys else place for place, choice in enumerate(choices)}
    out: dict[str, Any] = {}
    for label, wanted in mapping.items():
        place = next((place for place, choice in enumerate(choices) if choice.lower() == wanted.lower()), None)
        if place is not None:
            out[label] = choices[place] if keys else place
    return out


class _Text(HTMLParser):
    """The text of a piece of markup, a line break at each block it opens or closes, scripts and styles aside."""

    BLOCKS = {"br", "p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "table"}
    UNSHOWN = {"script", "style"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.hidden = 0

    def handle_starttag(self, tag: str, attrs: Any) -> None:
        if tag in self.UNSHOWN:
            self.hidden += 1
        if tag in self.BLOCKS:
            self.parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in self.UNSHOWN and self.hidden:
            self.hidden -= 1
        if tag in self.BLOCKS:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self.hidden:
            self.parts.append(data)


def text_of(markup: Any) -> Any:
    """A stimulus as text: the text its markup shows, blanks collapsed, one line per block (`<p>A</p>` is `A`). A value that
    is not text is returned as it is."""
    if not isinstance(markup, str):
        return markup
    parser = _Text()
    parser.feed(markup)
    parser.close()
    lines = (" ".join(line.split()) for line in "".join(parser.parts).splitlines())
    return "\n".join(line for line in lines if line)


def message_of(index: int, parameters: dict[str, Any], options: dict[str, Any], deadline: float) -> dict[str, Any]:
    """What the trial is and its right answer stay out of the message, as they stay off the screen."""
    return {"TrialIndex": index, "Stimulus": text_of(parameters.get("stimulus")), "ResponseOptions": list(options),
            "MaxResponseTime": deadline}


def answer_of(label: str | None, options: dict[str, Any], latency: float, window: Any = None) -> dict[str, Any]:
    """Both null for no option or no answer in time. jsPsych drops a response later than `window`, so a later answer
    arrives at the window's end; the record keeps the real time."""
    if label not in options:
        return {"response": None, "rt": None}
    rt = round(latency)
    if isinstance(window, (int, float)) and not isinstance(window, bool) and window > 0:
        rt = min(rt, int(window))
    return {"response": options[label], "rt": rt}


def same(response: Any, correct: Any) -> bool:
    """Whether a response is the right one: a key in any case, as jsPsych compares keys; a button by its place."""
    return str(response).lower() == str(correct).lower()


def record_of(trial: dict[str, Any], row: dict[str, Any], context: dict[str, Any]) -> dict[str, Any]:
    """A Behaverse Data Model `<TASK>.TrialEnd`, so one trial schema reads jsPsych and Behaverse tasks alike; jsPsych's
    `row` is the authority on whether it was answered."""
    response = row.get("response")
    answered = response is not None
    label = next((label for label, value in trial["options"].items() if value == response), None) if answered else None
    correct = None if trial["correct"] is None else answered and same(response, trial["correct"])
    return {
        "object": {"name": f"{trial['task']}.TrialEnd"},
        "trialContext": {"task": {"id": trial["task"]}, "block": {"id": trial["blockId"], "name": trial["block"]},
                         "trial": {"id": trial["trialId"], "indexInBlock": trial["index"] + 1},
                         "condition": trial["condition"], "types": TYPES},
        "result": {"isAnswered": answered, "isCorrect": correct, "response": label,
                   "responseTime": round(trial["latency"] / 1000, 3) if answered else None},
        "data": row,
        "context": context,
    }
