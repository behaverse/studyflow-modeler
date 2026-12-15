#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Play the language-model pools of a studyflow: each message a step sends to one is one request to that model.

A partial runner (packages/runtime-local/CONTRACT.md) for every pool with no process whose actor's `implementation`
names a model (`claude://…`, `ollama://…`); each reply is recorded with what answered and the request as sent.
"""

from __future__ import annotations

import base64
import json
import math
import mimetypes
import os
import random
import re
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from runner import STUDYFLOW, Step, actor_implementation, extension, fill, pools_played_by, serve  # the runner SDK, which the local runtime puts on PYTHONPATH
from exchange import delivered_once

AGENTIC = "https://w3id.org/studyflow/agentic"
OLLAMA = "http://localhost:11434"
MAX_TOKENS = 1024
# Ollama silently drops tokens past `num_ctx`, by default far shorter than a session, so the window is sized to the
# conversation: powers of two from MIN_CONTEXT, never shrinking, since a new size reloads the model, slower than a
# trial's window. Tokens are estimated generously: too large a window costs memory, too small loses the history.
MIN_CONTEXT = 32768
CHARS_PER_TOKEN = 2.5
REPLY_TOKENS = 256
CONTEXT: dict[str, int] = {}


def model_pools(plan: dict[str, Any]) -> list[str]:
    """The scheme says who plays the pool, so swapping the model, or the actor, is that one line."""
    return pools_played_by(plan, lambda pool: actor_implementation(pool).split("://", 1)[0] in CLIENTS)


def model_of(pool_id: str, pool: dict[str, Any]) -> tuple[str, str]:
    """`claude://<model>` or `ollama://<model>`, as the pool's `implementation` writes it; there is no default."""
    ref = actor_implementation(pool)
    if "://" not in ref:
        raise ValueError(f"{pool_id} names no model: set its implementation to claude://<model> or ollama://<model>")
    provider, model = ref.split("://", 1)
    return provider, model


def image_of(value: str, run_dir: Path) -> tuple[str, str] | None:
    """(media type, base64) of a `data:image/` value or of an image file in the run; None for any other text."""
    if value.startswith("data:image/") and ";base64," in value:
        media, data = value[len("data:"):].split(";base64,", 1)
        return media, data
    media = mimetypes.guess_type(value)[0] or ""
    if media.startswith("image/") and (run_dir / value).is_file():
        return media, base64.b64encode((run_dir / value).read_bytes()).decode()
    return None


def parts_of(content: Any, plan: dict[str, Any], run_dir: Path, values: dict[str, Any], scope: str) -> list[dict[str, Any]]:
    """In the content's order: a `Prompt`'s text for a null value its id names, an image, else the value's name and its
    text or JSON. Nothing else is added."""
    elements: dict[str, dict[str, Any]] = plan.get("elements") or {}
    parts: list[dict[str, Any]] = []
    for key, value in (content.items() if isinstance(content, dict) else [(None, content)]):
        if value is None:
            prompt = extension(elements.get(str(key)) or {}, AGENTIC, "prompt")
            text = fill(str((prompt or {}).get("attributes", {}).get("template") or ""), scope, values, plan)
            if text:
                parts.append({"text": text})
        elif isinstance(value, str) and (image := image_of(value, run_dir)):
            parts.append({"image": image})
        else:
            text = value if isinstance(value, str) else json.dumps(value)
            name = (elements.get(str(key)) or {}).get("name") or key
            parts.append({"text": text if key is None else f"{name}: {text}"})
    return parts


def post(url: str, body: dict[str, Any], headers: dict[str, str], timeout: float) -> dict[str, Any]:
    request = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"content-type": "application/json", **headers})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        # The server's own words, not just its status: Ollama says what it refused and why.
        raise RuntimeError(f"{url} answered {error.code}: {error.read().decode(errors='replace')[:500]}") from error


def get(url: str, timeout: float) -> dict[str, Any]:
    with urllib.request.urlopen(url, timeout=timeout) as response:
        return json.load(response)


def ask_claude(model: str, parts: list[dict[str, Any]], history: list[dict[str, Any]] = ()) -> tuple[str, dict[str, Any]]:  # type: ignore[assignment]
    """The reply and its record; `history` is the conversation so far, when the pool remembers."""
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        raise RuntimeError("ANTHROPIC_API_KEY is not set")

    def content(turn: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [
            {"type": "image", "source": {"type": "base64", "media_type": part["image"][0], "data": part["image"][1]}}
            if "image" in part else {"type": "text", "text": part["text"]}
            for part in turn
        ]
    options = {"max_tokens": MAX_TOKENS}
    messages = [{"role": turn["role"], "content": content(turn["parts"])} for turn in [*history, {"role": "user", "parts": parts}]]
    data = post("https://api.anthropic.com/v1/messages",
                {"model": model, **options, "messages": messages},
                {"x-api-key": key, "anthropic-version": "2023-06-01"}, timeout=60)
    reply = "".join(block.get("text", "") for block in data.get("content", []))
    return reply, {"model": model, "responseModel": data.get("model"), "options": options}


def listed(model: str) -> dict[str, Any]:
    """The model's digest and quantization, as `/api/tags` lists it (a name without a tag is its `:latest`)."""
    name = model if ":" in model else f"{model}:latest"
    found = next((m for m in get(f"{OLLAMA}/api/tags", timeout=5).get("models", []) if m.get("name") == name), None)
    if found is None:
        raise LookupError(f"/api/tags lists no {name}")
    return {"digest": found.get("digest"), "quantization": (found.get("details") or {}).get("quantization_level")}


DESCRIBED: dict[str, dict[str, Any]] = {}


def shown(show: dict[str, Any]) -> dict[str, Any]:
    """`kind` is `decision` when the model lists that capability (a probability per option, no text), else `chat`."""
    lengths = [value for key, value in (show.get("model_info") or {}).items() if key.endswith(".context_length")]
    kind = "decision" if "decision" in (show.get("capabilities") or []) else "chat"
    return {"parameters": show.get("parameters"), **({"contextLength": int(lengths[0])} if lengths else {}), "kind": kind}


def tokens_of(messages: list[dict[str, Any]]) -> int:
    return math.ceil(sum(len(m["content"]) for m in messages) / CHARS_PER_TOKEN) + REPLY_TOKENS


def context_window(model: str, messages: list[dict[str, Any]], limit: int | None) -> tuple[int, int]:
    estimate = tokens_of(messages)
    if limit and estimate > limit:
        raise RuntimeError(f"the conversation with {model} needs about {estimate} tokens, past the {limit} the model holds: "
                           "its earlier turns would be dropped")
    needed = max(MIN_CONTEXT, 2 ** math.ceil(math.log2(estimate * 1.25)))
    CONTEXT[model] = max(CONTEXT.get(model, 0), min(needed, limit) if limit else needed)
    return CONTEXT[model], estimate


def described(model: str) -> dict[str, Any]:
    """Looked up once a run, best effort: a lookup that fails is noted under `unrecorded` and tried again next message."""
    if model in DESCRIBED:
        return DESCRIBED[model]
    record: dict[str, Any] = {}
    for path, look in (
        ("/api/tags", lambda: listed(model)),
        ("/api/show", lambda: shown(post(f"{OLLAMA}/api/show", {"model": model}, {}, timeout=5))),
        ("/api/version", lambda: {"version": f"ollama {get(f'{OLLAMA}/api/version', timeout=5)['version']}"}),
    ):
        try:
            record.update(look())
        except Exception as error:  # noqa: BLE001 - best effort: noted in the record, never failing the answer
            record.setdefault("unrecorded", {})[path] = f"{type(error).__name__}: {error}"
    if "unrecorded" not in record:
        DESCRIBED[model] = record
    return record


def ask_ollama(model: str, parts: list[dict[str, Any]], history: list[dict[str, Any]] = ()) -> tuple[str, dict[str, Any]]:  # type: ignore[assignment]
    """The reply and its record; `history` is the conversation so far, when the pool remembers."""
    messages = [{
        "role": turn["role"],
        "content": "\n\n".join(part["text"] for part in turn["parts"] if "text" in part),
        "images": [part["image"][1] for part in turn["parts"] if "image" in part],
    } for turn in [*history, {"role": "user", "parts": parts}]]
    # `think: false` keeps a thinking model to its answer: a trial window is seconds long. `num_ctx` keeps the whole
    # conversation in the model's window (`context_window`).
    about = described(model)
    window, estimate = context_window(model, messages, about.get("contextLength"))
    options = {"stream": False, "think": False, "options": {"num_ctx": window}}
    data = post(f"{OLLAMA}/api/chat", {"model": model, **options, "messages": messages}, {}, timeout=120)
    tokens = {"contextEstimate": estimate, **({"promptTokens": data["prompt_eval_count"]} if "prompt_eval_count" in data else {})}
    return data["message"]["content"], {"model": model, "options": options, **tokens, **about}


def options_in(content: Any, plan: dict[str, Any]) -> list[str]:
    """The list under `ResponseOptions`, by key or by the name of the element the key is."""
    elements: dict[str, dict[str, Any]] = plan.get("elements") or {}
    for key, value in (content.items() if isinstance(content, dict) else []):
        if "ResponseOptions" in (key, (elements.get(str(key)) or {}).get("name")) and isinstance(value, list):
            return [str(option) for option in value]
    return []


def decision_request(model: str, parts: list[dict[str, Any]], history: list[dict[str, Any]], options: list[str]) -> dict[str, Any]:
    """`/v1/systemone`'s body: the conversation as `state`, and one choice question over the allowed answers."""
    images = [part["image"][1] for part in parts if "image" in part]
    return {
        "model": model,
        **({"state": [{"role": turn["role"], "content": "\n\n".join(part["text"] for part in turn["parts"] if "text" in part)}
                      for turn in history]} if history else {}),
        **({"images": images} if images else {}),
        "questions": {"response": {"type": "choice", "instructions": "\n\n".join(part["text"] for part in parts if "text" in part),
                                   "criteria": {option: None for option in options}}},
    }


def drawn(probabilities: dict[str, float], options: list[str], u: float) -> str:
    """The option `u` (in [0, 1)) falls on, the options in the message's order, each as wide as its probability."""
    total = sum(probabilities.get(option, 0.0) for option in options)
    if total <= 0:
        raise ValueError(f"the model gave no probability to any of {options}")
    edge = 0.0
    for option in options:
        edge += probabilities.get(option, 0.0) / total
        if u < edge:
            return option
    return next(option for option in reversed(options) if probabilities.get(option, 0.0) > 0)


def served_window(about: dict[str, Any]) -> int | None:
    """The window Ollama serves a model with: the `num_ctx` among its parameters, else its context length."""
    match = re.search(r"^num_ctx\s+(\d+)", str(about.get("parameters") or ""), re.MULTILINE)
    return int(match.group(1)) if match else about.get("contextLength")


def decide_ollama(model: str, parts: list[dict[str, Any]], history: list[dict[str, Any]], options: list[str], key: str) -> tuple[str, dict[str, Any]]:
    """Drawn from its probabilities by `key`, so the same seed, participant and trial draw the same answer."""
    if not options:
        raise ValueError(f"{model} is a decision model: it chooses among the answers a message lists under ResponseOptions, "
                         "and this message lists none")
    about = described(model)
    # `/v1/systemone` takes no `num_ctx`, so the state is cut to the window Ollama serves the model with; a message that
    # does not fit with the instructions alone fails here, before Ollama refuses it.
    history, truncated = fitted(model, parts, history, options, served_window(about))
    body = decision_request(model, parts, history, options)
    _, estimate = context_window(model, [{"content": json.dumps(body)}], served_window(about))
    data = post(f"{OLLAMA}/v1/systemone", body, {}, timeout=120)
    answer = data["answers"]["response"]
    u = random.Random(key).random()
    reply = drawn(answer["probabilities"], options, u)
    return reply, {"model": model, **about, "contextEstimate": estimate, "promptTokens": (data.get("usage") or {}).get("input_tokens"),
                   "probabilities": answer["probabilities"], "choice": answer.get("choice"), "confidence": answer.get("confidence"),
                   "draw": {"key": key, "u": u}, "kept": len(history) // 2, **({"truncated": True} if truncated else {})}


def fitted(model: str, parts: list[dict[str, Any]], history: list[dict[str, Any]], options: list[str], limit: int | None) -> tuple[list[dict[str, Any]], bool]:
    """The oldest exchanges go first, those that carried the instructions kept; and whether any went."""
    kept = list(history)
    while limit and tokens_of([{"content": json.dumps(decision_request(model, parts, kept, options))}]) > limit:
        oldest = next((n for n in range(0, len(kept), 2) if not kept[n].get("instructs")), None)
        if oldest is None:
            break
        del kept[oldest:oldest + 2]
    return kept, len(kept) < len(history)


CLIENTS = {"claude": ask_claude, "ollama": ask_ollama}


# By the id the walk gives each conversation; they last the run.
CONVERSATIONS: dict[str, list[dict[str, Any]]] = {}


def remembered(history: list[dict[str, Any]], window: int | None) -> list[dict[str, Any]]:
    """Under `memory: window`, the exchanges that carried the instructions and the last `window` others, in order."""
    if window is None:
        return history
    exchanges = [history[i:i + 2] for i in range(0, len(history), 2)]
    recent = len(exchanges) - window
    return [turn for n, exchange in enumerate(exchanges) if n >= recent or exchange[0].get("instructs") for turn in exchange]


def execute(step: Step) -> str:
    provider, model = model_of(step.id, step.element)
    if provider not in CLIENTS:
        raise ValueError(f"{step.id}: this runner speaks {', '.join(CLIENTS)}, not {provider}://")
    message = step.message or {}
    # Placeholders resolve from the asking step's scope: the flow's `sourceRef`, else the pool itself.
    asked_by = str(((step.elements.get(str(message.get("flow"))) or {}).get("attributes") or {}).get("sourceRef") or step.id)
    parts = parts_of(message.get("content"), step.plan, step.run_dir, step.values, asked_by)
    if not parts:
        raise ValueError(f"the message to {step.id} carries nothing to ask")
    history: list[dict[str, Any]] = []
    window = (step.conversation or {}).get("window")
    if step.conversation:
        history = CONVERSATIONS.setdefault(step.conversation["id"], [])
        if len(history) != 2 * step.conversation["turn"]:
            raise RuntimeError(f"{step.id}: the conversation '{step.conversation['id']}' is at turn {step.conversation['turn']}, and this "
                               f"runner holds {len(history) // 2} of its exchanges: it was started again, and lost them")
    sent_history = remembered(history, window)
    # A request the walk stops (`--step-timeout`) answers at once and is left to finish, its reply dropped: ending this
    # process would lose every conversation it holds.
    if provider == "ollama" and described(model).get("kind") == "decision":
        # Keyed by seed, asker and trial, so a re-run draws the same answers whatever ids a task gives its messages.
        key = (f"{step.seed}:{step.asker['id']}:{step.asker['n']}" if step.asker else f"{step.seed}:{message.get('id')}")
        options = options_in(message.get("content"), step.plan)
        reply, record = step.unless_cancelled(lambda: decide_ollama(model, parts, sent_history, options, key))
    else:
        reply, record = step.unless_cancelled(lambda: CLIENTS[provider](model, parts, sent_history))
    print(f"{provider}://{model}: {reply.strip()[:160]!r}")
    # The request as sent, as far as a record needs it.
    texts = "\n\n".join(part["text"] for part in parts if "text" in part)
    sent = {"text": texts[:4000], "images": sum("image" in part for part in parts)}
    if step.conversation:
        sent["turn"] = step.conversation["turn"]
        sent["remembered"] = record.get("kept", len(sent_history) // 2)
        content = message.get("content")
        instructs = isinstance(content, dict) and any(value is None and delivered_once(str(key), step.elements) for key, value in content.items())
        history += [{"role": "user", "parts": parts, **({"instructs": True} if instructs else {})}, {"role": "assistant", "parts": [{"text": reply}]}]
    # What the actor remembered for this message.
    memory = ("window" if window is not None else "conversation") if step.conversation else "none"
    step.note(**record, memory=memory, **({"window": window} if window is not None else {}), sent=sent)
    return reply


if __name__ == "__main__":
    raise SystemExit(serve(model_pools, execute))
