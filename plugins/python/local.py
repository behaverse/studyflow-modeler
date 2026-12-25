#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = ["pyyaml>=6.0", "joblib>=1.3"]
# ///
# The implementations' packages are the study's `dependencies`, which the local runtime adds with `uv run --with`;
# joblib is the runner's own, keeping a value that is not JSON between two steps.
"""Run the `python://` elements of a studyflow.

A partial runner (packages/runtime-local/CONTRACT.md) whose claims are not live: its elements are replayable, so the
local runtime's reuse and branching apply to them.
"""

from __future__ import annotations

import difflib
import functools
import importlib
import importlib.metadata
import json
import platform
import random
import re
import shutil
import sys
from pathlib import Path
from typing import Any, Callable, Iterator

import yaml

import feel  # the local runtime's FEEL, packages/runtime-local/python/feel.py
from exchange import schema_columns  # the SDK's reading of a data element's schema
from runner import PLACEHOLDER, Step, fill, resolve, serve  # and its runner SDK


def split_binding(text: str | None) -> tuple[str | None, str | None]:
    """Grammar: `slot = selection`, either half optional; `==` belongs to the selection, not the split."""
    value = (text or "").strip()
    if not value:
        return None, None
    if re.fullmatch(r"self|\*|[A-Za-z_]\w*", value):
        return value, None
    both = re.fullmatch(r"(self|\*|[A-Za-z_]\w*)\s*=(?!=)\s*(\S.*)", value)
    if both:
        return both.group(1), both.group(2).strip()
    return None, value


def placeholder_of(value: Any) -> str | None:
    """The name a value cites when it is one placeholder and nothing else: `"{model}"`, or an unquoted `{model}`, which
    YAML reads as a one-key mapping."""
    if isinstance(value, dict) and len(value) == 1 and None in value.values():
        value = f"{{{next(iter(value))}}}"
    match = PLACEHOLDER.fullmatch(value.strip()) if isinstance(value, str) else None
    return match.group(1) if match else None


DATA_ELEMENT_TAGS = {"dataObjectReference", "dataStoreReference", "dataObject", "dataStore", "property"}


class Plan:
    """The `plan.json` digest the local runtime hands over."""

    def __init__(self, digest: dict[str, Any]) -> None:
        self.study: dict[str, Any] = digest.get("study") or {}
        self.sources: list[Path] = [Path(p) for p in digest.get("sources") or []]
        self.elements: dict[str, dict[str, Any]] = digest.get("elements") or {}
        # The names that cite one element each, which a placeholder or an expression may use.
        self.names: dict[str, str] = digest.get("names") or {}

    def seed(self) -> str | None:
        return self.study.get("seed")

    def datum(self, element_id: str) -> str:
        """The data an element holds: the data store a reference names, else the element itself."""
        store = ((self.elements.get(element_id) or {}).get("attributes") or {}).get("dataStoreRef")
        return store if (self.elements.get(store) or {}).get("type") == "dataStore" else element_id

    def name_of(self, element_id: str) -> str | None:
        """The name an element goes by: its own, else, for a reference, its data store's."""
        if element_id in self.names:
            return self.names[element_id]
        held = self.datum(element_id)
        return (self.elements.get(held) or {}).get("name") if held != element_id else None

    def artifact(self, element_id: str) -> tuple[str | None, str | None]:
        element = self.elements.get(element_id)
        if element is None or element.get("type") not in DATA_ELEMENT_TAGS:
            return None, None
        attributes = element.get("attributes") or {}
        held = (self.elements.get(self.datum(element_id)) or {}).get("attributes") or {}
        return attributes.get("uri") or held.get("uri"), attributes.get("format") or held.get("format")

    def log(self, element_id: str, fmt: str) -> bool:
        """Whether the element is a log: a `.jsonl` data store, which grows a line at a time."""
        return fmt == "jsonl" and (self.elements.get(element_id) or {}).get("type") == "dataStoreReference"

    def appends(self, element_id: str, value: Any, fmt: str) -> bool:
        """Whether writing `value` adds a line to the element rather than replacing it: one record, a mapping, into a log."""
        return self.log(element_id, fmt) and isinstance(value, dict)

    def written(self, element_id: str) -> bool:
        """Whether a step of the study writes the element, or the data store it shows, so it is never a boundary input."""
        held = self.datum(element_id)
        return any(output.get("target") and self.datum(output["target"]) == held
                   for element in self.elements.values() for output in element.get("outputs") or [])

    def schema_columns(self, element_id: str) -> list[dict[str, Any]]:
        """The columns the schema bound to a data element declares (`exchange.schema_columns`); none without one."""
        return schema_columns(self.elements.get(element_id) or {}, self.elements) or []

    def columns(self, element_id: str) -> list[str]:
        return [column["name"] for column in self.schema_columns(element_id)]

    def with_lists(self, element_id: str, table: Any) -> Any:
        """A CSVW column with a `separator` holds several values in a cell (`left right`), read as a list; an empty cell
        is no value."""
        import pandas
        for column in self.schema_columns(element_id):
            if column.get("separator") and column["name"] in table:
                table[column["name"]] = [[] if pandas.isna(cell) else str(cell).split(column["separator"]) for cell in table[column["name"]]]
        return table


def format_for(uri: str, declared: str | None) -> str:
    return declared or Path(uri).suffix.lstrip(".").lower()


def load_artifact(path: Path, fmt: str) -> Any:
    if fmt == "parquet":
        import pandas
        return pandas.read_parquet(path)
    if fmt == "csv":
        import pandas
        return pandas.read_csv(path)
    if fmt == "jsonl":
        # Nested keys become `a.b` columns, so an analysis groups by what the records nest.
        import pandas
        return pandas.json_normalize([json.loads(line) for line in path.read_text().splitlines() if line.strip()])
    if fmt == "json":
        return json.loads(path.read_text())
    if fmt == "joblib":
        import joblib
        return joblib.load(path)
    raise ValueError(f"no handler for format {fmt!r} ({path})")


def save_artifact(value: Any, path: Path, fmt: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if fmt == "parquet":
        value.to_parquet(path)
    elif fmt == "csv":
        import pandas
        positional = isinstance(value.index, pandas.RangeIndex)
        value.to_csv(path, index=not positional)
    elif fmt == "jsonl":
        value.to_json(path, orient="records", lines=True)
    elif fmt == "json":
        path.write_text(json.dumps(value, indent=2, default=str))
    elif fmt == "joblib":
        import joblib
        joblib.dump(value, path)
    elif fmt in ("png", "svg", "pdf"):
        value.savefig(path, dpi=150, bbox_inches="tight")
    else:
        raise ValueError(f"no handler for format {fmt!r} ({path})")


def append_record(record: dict[str, Any], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a") as file:
        file.write(json.dumps(record, separators=(",", ":"), default=str) + "\n")


def write_digits_table(path: Path) -> None:
    from sklearn.datasets import load_digits

    frame = load_digits(as_frame=True).frame
    path.parent.mkdir(parents=True, exist_ok=True)
    frame.to_csv(path, index=False)


# Not part of the contract: a shipped example's boundary inputs, keyed by `uri`.
BOUNDARY_INPUTS: dict[str, Callable[[Path], None]] = {
    "digits.csv": write_digits_table,
}


@functools.cache
def distribution(top: str) -> str | None:
    """`<distribution> <version>` of what provides a top-level package, the standard library being Python's own;
    None when no installed metadata names one."""
    if top in sys.stdlib_module_names:
        return f"python {platform.python_version()}"
    names = importlib.metadata.packages_distributions().get(top)
    # ponytail: the first distribution naming the package; a namespace package several share wants the one holding the module.
    return f"{names[0]} {importlib.metadata.version(names[0])}" if names else None


def resolve_implementation(implementation: str) -> Any:
    """The callable a `python://pkg.mod.fn` path names. A pin, `@1.2`, holds when the installed version starts with
    its components (1.2.3, not 1.20); a mismatch, or no metadata to compare, is an error naming both."""
    if not implementation.startswith("python://"):
        raise ValueError(f"this runner only implements python://, not {implementation!r}")
    path, _, pin = implementation[len("python://"):].partition("@")
    if pin:
        found = distribution(path.split(".")[0])
        wanted = re.split(r"[.+]", pin)
        if not found or re.split(r"[.+]", found.split()[-1])[:len(wanted)] != wanted:
            raise ImportError(f"{implementation} pins {pin}, and "
                              + (f"{found} is installed" if found else f"no installed distribution provides {path.split('.')[0]}"))
    parts = path.split(".")
    for cut in range(len(parts), 0, -1):
        try:
            module = importlib.import_module(".".join(parts[:cut]))
        except ImportError:
            continue
        target = module
        for attribute in parts[cut:]:
            target = getattr(target, attribute)
        return target
    raise ImportError(f"cannot import {path!r}")


def strings(value: Any) -> Iterator[str]:
    """Every string an argument holds, down its lists and mappings, keys included: what a step can name a column by."""
    if isinstance(value, str):
        yield value
    elif isinstance(value, (list, tuple, dict)):
        for item in value.items() if isinstance(value, dict) else value:
            yield from strings(item)


def missing_column(error: KeyError, arguments: list[Any]) -> str | None:
    """`reads column 'X', which the table does not have (closest: 'Y')` for a DataFrame column the step names; None for
    any other KeyError."""
    pandas = sys.modules.get("pandas")
    named = set(strings(arguments))  # only these read as column names: pandas words other KeyErrors as sentences
    tables = [value for value in arguments if pandas and isinstance(value, pandas.DataFrame)]
    key = error.args[0] if error.args else None
    for column in key if isinstance(key, list) else [key]:  # `dropna(subset=...)` raises the missing ones as a list
        table = next((t for t in tables if column not in t.columns), None) if isinstance(column, str) and column in named else None
        if table is not None:
            closest = difflib.get_close_matches(column, [str(c) for c in table.columns], n=1)
            return f"reads column {column!r}, which the table does not have" + (f" (closest: {closest[0]!r})" if closest else "")
    return None


def jsonable(value: Any) -> bool:
    try:
        json.dumps(value)
        return True
    except (TypeError, ValueError):
        return False


def plain(value: Any) -> Any:
    """NumPy's numbers and yes/no as Python's own, and pandas' missing value as None. TypeError for what JSON would change
    or cannot write: a key that is no text, a tuple, a whole number above 2**53, a table."""
    numpy, pandas = sys.modules.get("numpy"), sys.modules.get("pandas")
    if type(value) is list:
        return [plain(item) for item in value]
    if type(value) is dict and all(isinstance(key, str) for key in value):
        return {key: plain(item) for key, item in value.items()}
    if pandas and value is pandas.NA:
        return None
    if numpy and isinstance(value, numpy.generic) and value.dtype.kind in "biuf":
        value = value.item()
    if value is None or isinstance(value, (str, float)) or (isinstance(value, int) and abs(value) <= 2**53):
        return value
    raise TypeError(type(value).__name__)


def for_study(value: Any) -> Any:
    """The value the study can hold and the next step read as it was, with plain numbers; else the value itself, which spills."""
    try:
        return value if jsonable(value) else plain(value)
    except (TypeError, RecursionError):
        return value


class Run:
    def __init__(self, studyflow: Plan, repo: Path, cache: Path, sources: list[Path], bound: dict[str, Any] | None = None,
                 given: dict[str, Any] | None = None) -> None:
        self.studyflow = studyflow
        self.repo = repo
        # Values that fit neither JSON nor a declared artifact spill here, for the next hand-off.
        self.spill = cache / "values"
        self.sources = sources
        self.given = given or {}  # what the study holds, where a null may stand for a value it cannot hold
        self.values: dict[str, Any] = {key: held for key, held in self.given.items() if held is not None or not self.kept_apart(key)}
        # The JSON-able values this hand-off binds: what the walk is handed back.
        self.bound: dict[str, Any] = {} if bound is None else bound

    def kept_apart(self, element_id: str) -> bool:
        """Whether its value is in its file or spilled."""
        uri, _ = self.studyflow.artifact(element_id)
        return bool(uri and (self.repo / uri).exists()) or (self.spill / f"{self.studyflow.datum(element_id)}.joblib").exists()

    def namespace(self) -> dict[str, Any]:
        space: dict[str, Any] = {}
        for element_id, value in self.values.items():
            space[element_id] = value
            name = self.studyflow.names.get(element_id)
            if name:
                space[name] = value
        return space

    def evaluate(self, expression: str, extra: dict[str, Any] | None = None, language: str | None = None) -> Any:
        if language and "feel" not in language.lower():
            raise ValueError(f"a {language} expression — every Studyflow expression is FEEL")
        space = self.namespace()
        space.update(extra or {})
        return feel.evaluate(expression, space)

    def value_of(self, element_id: str) -> Any:
        if element_id in self.values:
            return self.values[element_id]
        key = self.studyflow.datum(element_id)
        if key in self.values:
            return self.values[key]
        uri, declared = self.studyflow.artifact(element_id)
        if uri:
            path = self.repo / uri
            fmt = format_for(uri, declared)
            if self.studyflow.log(element_id, fmt) and self.studyflow.written(element_id) and (not path.exists() or path.stat().st_size == 0):
                # A log the study's own steps add to, before its first line: a table with no row, and its schema's columns.
                import pandas
                value = pandas.DataFrame(columns=self.studyflow.columns(element_id))
            else:
                if not path.exists():
                    self.stage_input(uri, path)
                value = load_artifact(path, fmt)
                if fmt == "csv":
                    value = self.studyflow.with_lists(element_id, value)
            self.values[element_id] = value
            return value
        spilled = self.spill / f"{key}.joblib"
        if spilled.exists():
            import joblib
            value = joblib.load(spilled)
            self.values[element_id] = value
            return value
        raise KeyError(f"nothing has bound {element_id!r} and it declares no uri")

    def stage_input(self, uri: str, path: Path) -> None:
        for directory in self.sources:
            source = directory / uri
            if source != path and source.exists():
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, path)
                print(f"staged {uri} from {source}")
                return
        build = BOUNDARY_INPUTS.get(uri)
        if build is None:
            raise FileNotFoundError(f"{uri} is a boundary input nothing here can produce")
        build(path)
        print(f"prepared {uri}, a boundary input this studyflow ships")

    def held(self, name: str) -> Any:
        """Loaded from its artifact when it has one; None for a name no element has, or one with nothing bound yet."""
        source = self.by_name(name)
        if source not in self.values and source not in self.studyflow.elements:
            return None
        try:
            return self.value_of(source)
        except KeyError:
            return None

    def cites(self) -> dict[str, Any]:
        """What the placeholder rule reads of the plan: its elements, and the names that cite one each."""
        return {"elements": self.studyflow.elements, "names": self.studyflow.names}

    def resolve(self, path: str, element_id: str) -> Any:
        """The SDK's placeholder rule, with an element's value loaded from its artifact (`held`)."""
        return resolve(path, element_id, self.values, self.cites(), self.held)

    def resolve_argument(self, value: Any, element_id: str) -> Any:
        """An argument that is one placeholder is the value it cites, a table or a model, not its text; inside a
        longer string a placeholder is text. A mapping with `implementation` is a call first."""
        path = placeholder_of(value)
        if path is not None:
            found = self.resolve(path, element_id)
            if found is None:
                return value if isinstance(value, str) else f"{{{path}}}"  # as written, quoted or not
            return found
        if isinstance(value, str):
            return fill(value, element_id, self.values, self.cites(), self.held)
        if isinstance(value, dict) and "implementation" in value:
            nested = self.resolve_arguments(value.get("arguments") or {}, element_id)
            return resolve_implementation(value["implementation"])(*nested.pop("__args__", []), **nested)
        if isinstance(value, dict):
            return {k: self.resolve_argument(v, element_id) for k, v in value.items()}
        if isinstance(value, list):
            return [self.resolve_argument(v, element_id) for v in value]
        return value

    def by_name(self, reference: str) -> str:
        for element_id, name in self.studyflow.names.items():
            if name == reference:
                return element_id
        # A data store, by its name.
        for element_id, element in self.studyflow.elements.items():
            if element.get("type") == "dataStore" and element.get("name") == reference:
                return element_id
        return reference

    def resolve_arguments(self, arguments: dict, element_id: str) -> dict:
        resolved: dict[str, Any] = {}
        for key, value in (arguments or {}).items():
            if key == "args":
                resolved["__args__"] = [self.resolve_argument(v, element_id) for v in value]
            else:
                resolved[key] = self.resolve_argument(value, element_id)
        return resolved

    def execute(self, element: dict[str, Any]) -> Any:
        implementation = element["attributes"].get("implementation") or ""
        keywords: dict[str, Any] = {}
        receiver: list[Any] = []
        # Standard form names slots structurally: an association targets a `bpmn:DataInput` whose `name` is the slot.
        io_slots: dict[str, str] = element.get("ioSlots") or {}
        for binding in element.get("inputs") or []:
            slot, lens = split_binding(binding.get("transformation"))
            if not slot:
                slot = io_slots.get(binding.get("target") or "")
            source_id = binding["source"]
            value = self.value_of(source_id)
            if lens:
                value = self.evaluate(lens, language=binding.get("language"))
            name = slot or self.studyflow.name_of(source_id) or source_id
            if name in ("self", "*"):
                # Positional, not keyword: `self` is an unbound method's receiver, `*` feeds a `*args` callable.
                receiver.append(value)
            elif name in keywords:
                raise ValueError(f"two data edges into {element['id']} fill the slot {name!r}; name the slot on one of them (`slot = selection`)")
            else:
                keywords[name] = value

        arguments = yaml.safe_load(element["additionalArguments"]) if element.get("additionalArguments") else {}
        resolved = self.resolve_arguments(arguments or {}, element["id"])
        positional = receiver + resolved.get("__args__", [])
        keywords.update({k: v for k, v in resolved.items() if k != "__args__"})

        target = resolve_implementation(implementation)
        print(f"implementation {implementation}")
        try:
            result = target(*positional, **keywords)
        except KeyError as error:
            missing = missing_column(error, [*positional, *keywords.values()])
            if missing is None:
                raise
            raise LookupError(missing) from None

        for binding in element.get("outputs") or []:
            target_id = binding.get("target")
            if not target_id:
                continue
            expression = binding.get("transformation") or ""
            bound = for_study(self.evaluate(expression, {"result": result}, language=binding.get("language")) if expression else result)
            uri, declared_format = self.studyflow.artifact(target_id)
            if uri and self.studyflow.appends(target_id, bound, format_for(uri, declared_format)):
                # The store's value stays its file, every line of it, so the one record is not bound in its place.
                append_record(bound, self.repo / uri)
                print(f"appended a line to {uri}")
                continue
            datum = self.studyflow.datum(target_id)
            self.values[target_id] = self.values[datum] = bound
            spilled = self.spill / f"{datum}.joblib"
            if jsonable(bound):
                self.bound[target_id] = bound
                spilled.unlink(missing_ok=True)
            elif self.given.get(target_id) is not None:
                self.bound[target_id] = None  # or a condition, or the next step, would take an earlier pass's value for it
            if uri:
                path = self.repo / uri
                save_artifact(bound, path, format_for(uri, declared_format))
                print(f"saved {uri} ({path.stat().st_size} bytes)")
            elif not jsonable(bound):
                import joblib
                self.spill.mkdir(parents=True, exist_ok=True)
                joblib.dump(bound, spilled)
        return result


def claims(plan: dict[str, Any]) -> dict[str, Any]:
    """Replayable, not live: the local runtime's skip/reuse and branching apply to these elements."""
    return {"live": False, "elements": [
        element_id for element_id, element in (plan.get("elements") or {}).items()
        if (element["attributes"].get("implementation") or "").startswith("python://")
    ]}


def execute(step: Step) -> Any:
    studyflow = Plan(step.plan)
    # The root seed comes from the study itself, and every hand-off starts from it.
    seed = studyflow.seed()
    if seed:
        try:
            random.seed(int(seed))
            import numpy
            numpy.random.seed(int(seed) % 2**32)
        except Exception:  # noqa: BLE001, S110 - a non-numeric seed seeds nothing
            pass
    if not step.element:
        raise KeyError(f"no element {step.id!r} in the diagram")
    run = Run(studyflow, step.run_dir, step.cache, sources=[*studyflow.sources, Path.cwd()], bound=step.bound, given=step.values)
    result = for_study(run.execute(step.element))
    # For the record only: what provided the implementation.
    step.note(version=distribution(step.element["attributes"]["implementation"][len("python://"):].split(".")[0]))
    return result if jsonable(result) else None  # a result the walk cannot hold stays with its data outputs


if __name__ == "__main__":
    sys.exit(serve(claims, execute))
