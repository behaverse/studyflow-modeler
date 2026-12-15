#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""A simulated participant that knows no task (SKILL.md beside this file).

A partial runner (packages/runtime-local/CONTRACT.md) for every pool whose actor's `implementation` is
`simulate://random`. It knows no task, so it plants no effect: a known truth needs the task's own plugin's actor.
"""

from __future__ import annotations

import random
from typing import Any

from runner import STUDYFLOW, Step, actor_implementation, pools_played_by, serve  # the runner SDK, which the local runtime puts on PYTHONPATH

RANDOM = "simulate://random"


def claims(plan: dict[str, Any]) -> list[str]:
    return pools_played_by(plan, lambda pool: actor_implementation(pool).split("@")[0] == RANDOM)


def options_in(content: Any) -> list[str]:
    """The options a message lists: its own `ResponseOptions`, else those of the one value of it that lists some."""
    if isinstance(content, dict) and content.get("ResponseOptions"):
        return [str(option) for option in content["ResponseOptions"]]
    values = content.values() if isinstance(content, dict) else []
    return next(([str(option) for option in value["ResponseOptions"]] for value in values
                 if isinstance(value, dict) and value.get("ResponseOptions")), [])


def answer(seed: Any, message: dict[str, Any]) -> str:
    """One option the message lists, drawn by the seed and the message's id; `READY` when it lists none."""
    options = options_in(message.get("content"))
    return random.Random(f"{seed}:{message.get('id')}").choice(options) if options else "READY"


def execute(step: Step) -> Any:
    step.note(actor=RANDOM)
    return answer(step.seed, step.message or {})


if __name__ == "__main__":
    raise SystemExit(serve(claims, execute))
