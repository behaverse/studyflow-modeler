#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["pyyaml>=6.0"]
# ///
"""Run the Behaverse tasks of a studyflow: on the Unity WebGL build in this machine's browser, or on the simulated build.

Usage:
    studyflow run <diagram> --runtime local [--option auto]   # the local runtime walks, this runner performs

A partial runner (packages/runtime-local/CONTRACT.md) for every `behaverse:Task` and `behaverse:SimulatedActor` pool.
`--option auto` gives every person's task to the build's own bot, so a run needs nobody at the screen.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

from runner import Step, pools_played_by, serve  # the runner SDK, which the local runtime puts on PYTHONPATH
# The rest are beside this file.
import simulated
import unity
from task import DEFAULT_BUILD, behaverse_extension, build_of, implementation_of, simulated_actor_of

# The builds a task can play on, by the name its `implementation` gives (`behaverse://assessment-unity`). A build's
# module has a `check`, called before the run starts, and a `play`.
BUILDS = {"assessment-unity": unity, "simulated": simulated}


def claimed_tasks(plan: dict[str, Any], args: argparse.Namespace) -> list[str]:
    """A missing Unity build, or a build no runner plays, fails the run here, before another pool's robot has greeted."""
    elements = plan.get("elements") or {}
    tasks = {eid: element for eid, element in elements.items() if behaverse_extension(element) is not None
             and implementation_of(element).split("://")[0] in ("", "behaverse")}
    builds = {eid: build_of(element, elements) for eid, element in tasks.items()}
    unplayed = sorted(f"{eid} ({build})" for eid, build in builds.items() if build not in BUILDS)
    if unplayed:
        raise ValueError(f"{', '.join(unplayed)} {'names a build' if len(unplayed) == 1 else 'name builds'} no runner "
                         f"plays yet; name behaverse://{DEFAULT_BUILD}, or no build, to play on the Unity build")
    for build in sorted(set(builds.values())):
        BUILDS[build].check(args)
    return [*tasks, *pools_played_by(plan, simulated_actor_of)]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--build", type=Path, default=None, metavar="DIR", help="the Unity WebGL build (default: $UNITY_BUILD_PATH)")
    parser.add_argument("--port", type=int, default=0, help="serve the stage on this port (default: a free one)")
    parser.add_argument("--timeout", type=float, default=0, help="give up on a task after this many seconds (default: wait)")
    parser.add_argument("--no-browser", action="store_true", help="print the stage URL instead of opening it")
    parser.add_argument("--auto", action="store_true", help="every task is played by its bot, so nobody needs to be at the screen")
    args = parser.parse_args()

    def execute(step: Step) -> Any:
        if step.element.get("type") == "participant":
            return simulated.take(step)
        return BUILDS[build_of(step.element, step.elements)].play(step, args)

    # The person is at the screen and the terminal: what this prints is for them, not the run log.
    return serve(lambda plan: claimed_tasks(plan, args), execute, terminal=True)


if __name__ == "__main__":
    sys.exit(main())
