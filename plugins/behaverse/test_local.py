"""Self-check of local.py; run it with
`PYTHONPATH=packages/runtime-local/python uv run --with pyyaml python plugins/behaverse/test_local.py`."""

import argparse
import tempfile
from pathlib import Path

import local as behaverse  # beside this file

NAMESPACE = "https://w3id.org/studyflow/behaverse"


def task(**attributes):
    return {"id": "Play", "type": "choreographyTask", "parent": "Subject",
            "extensions": [{"namespace": NAMESPACE, "type": "task", "attributes": {"instrument": "NB", **attributes}}]}


def refused(elements, args, error, message):
    try:
        behaverse.claimed_tasks({"elements": elements}, args)
    except error as raised:
        assert message in str(raised), raised
        return
    raise AssertionError(f"claimed what it should refuse: {message}")


def flow(fid, source, target):
    return {"id": fid, "type": "messageFlow", "attributes": {"sourceRef": source, "targetRef": target}}


with tempfile.TemporaryDirectory() as folder:
    (Path(folder) / "index.html").write_text("")
    built, missing = (argparse.Namespace(build=Path(folder) / place) for place in (".", "none"))
    # A task on the Unity build is claimed once the build is there, whether its `implementation` names it or nothing.
    for play in (task(), task(implementation="behaverse://assessment-unity@26.10")):
        plan = {"Play": play, "Other": {"id": "Other", "type": "task"}}
        assert behaverse.claimed_tasks({"elements": plan}, built) == ["Play"]
        refused(plan, missing, FileNotFoundError, "no Unity WebGL build")
    # Each build is its own module's: one no module plays stops the run before its first step.
    godot = task(implementation="behaverse://assessment-godot@26.11.0")
    refused({"Play": godot}, built, ValueError, "Play (assessment-godot) names a build no runner plays yet")
    # The simulated build needs no Unity one, and another plugin's scheme is that plugin's.
    actor = {"id": "Actor", "type": "participant", "attributes": {}, "extensions": [
        {"namespace": NAMESPACE, "type": "simulatedActor", "attributes": {"accuracy": "default: 0.9"}}]}
    flows = {"Trial": flow("Trial", "Play", "Actor"), "Answer": flow("Answer", "Actor", "Play")}
    for play in (task(), godot):
        assert behaverse.claimed_tasks({"elements": {"Play": play, "Actor": actor, **flows}}, missing) == ["Play", "Actor"]
    assert behaverse.claimed_tasks({"elements": {"Play": task(implementation="other://assessment")}}, missing) == []
print("local: ok")
