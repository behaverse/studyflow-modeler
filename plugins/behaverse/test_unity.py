"""Self-check of unity.py; run it with
`PYTHONPATH=packages/runtime-local/python uv run --with pyyaml python plugins/behaverse/test_unity.py`."""

import argparse
import json
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import unity  # beside this file


def task(**attributes):
    return {"id": "Play", "type": "choreographyTask", "parent": "Subject",
            "extensions": [{"namespace": "https://w3id.org/studyflow/behaverse", "type": "task", "attributes": {"instrument": "NB", **attributes}}]}


# An attribute may cite a property the run wrote: the walk hands the step its attributes resolved, so one task plays the
# timeline the allocation drew; what the walk could not resolve it hands as written.
assert unity.task_payload(task(timeline="{nback_order}"), auto=True, resolved={"timeline": "NBack_2back_first"})["timeline"] == "NBack_2back_first"
assert unity.task_payload(task(timeline="{unset}"), auto=True, resolved={"timeline": "{unset}"})["timeline"] == "{unset}"

# A study writes BDM's names and the build gets its own, or a refusal saying why: the rows the browser runner is held to too.
for row in json.loads((Path(__file__).parent / "tests" / "unity-settings.json").read_text(encoding="utf-8")):
    try:
        config = unity.game_config("Play", row["instrument"], "T", row["parameters"], row["outside"])
        assert "error" not in row and config == row["config"], (row["label"], config)
    except ValueError as error:
        assert "error" in row and row["error"] in str(error) and "'Play'" in str(error), (row["label"], error)
# The payload carries them translated; `Bot:` holds the build's bot's own fields, left as they are.
paced = {"Blocks": {"B": {"Parameters": {"stimulus_duration": 1}}}, "Bot": {"StimulusDisplayDuration": 0.3}}
payload = unity.task_payload({**task(timeline="T"), "parameters": paced}, auto=True)
assert payload["parameters"] == {"Blocks": {"B": {"Parameters": {"StimulusDisplayDuration": 1}}}}, payload
assert payload["bot"] == {"StimulusDisplayDuration": 0.3}, payload

# The stage window runs at full speed even when it is occluded or on another Space.
argv = unity.stage_argv("chrome", "http://127.0.0.1:1/", "/tmp/profile")
assert argv[:2] == ["chrome", "--app=http://127.0.0.1:1/"], argv
assert set(unity.chromium.UNTHROTTLED) <= set(argv), argv

# A task the walk stops answers at once, so the walk never has to end this runner, and its window closes behind the
# answer. A sleeping process stands in for the browser, and an empty folder for the build.
with tempfile.TemporaryDirectory() as folder:
    build, profile = Path(folder) / "build", Path(folder) / "profile"
    build.mkdir()
    (build / "index.html").write_text("")
    profile.mkdir()
    windows = []
    unity.open_stage = lambda url: windows.append(subprocess.Popen(
        [sys.executable, "-c", "import time; time.sleep(30)", f"--user-data-dir={profile}"])) or windows[-1]
    step = unity.Step("Play", {"elements": {"Play": task(timeline="T")}}, {}, run_dir=Path(folder) / "run")
    stopped = []
    threading.Timer(0.3, lambda: stopped.append(time.monotonic()) or step._cancelled.set()).start()
    try:
        unity.play(step, argparse.Namespace(build=build, port=0, timeout=0, no_browser=False, auto=True))
        raise AssertionError("a stopped task completed")
    except unity.Cancelled:
        answered = time.monotonic() - stopped[0]
    assert answered < 0.5, f"a stopped task answered {answered:.2f}s after the stop"
    assert windows[0].wait(timeout=5) is not None  # its window closes
    for _ in range(50):  # and its profile goes
        if not profile.exists():
            break
        time.sleep(0.1)
    assert not profile.exists()
print("unity: ok")
