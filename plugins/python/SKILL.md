---
name: python
description: "Executes elements whose implementation is a python:// entry point, with the study's dependencies installed. Use when a diagram calls Python functions for its data or analysis steps."
license: MIT
compatibility: "Local runtime with uv."
metadata:
  schemes: "python"  # the <scheme>:// references its runners execute
  runtimes:
    local: "uv run --script local.py"
  modeler: "modeler.ts"
---

A runner-only plugin for the core vocabulary. It claims any element whose `implementation` is
`python://<module>.<callable>` and calls it with the element's inputs, in an environment that holds the study's
`dependencies`.

```yaml
read_trials:
  type: ServiceTask
  name: Read the trial list
  additionalArguments:
    orient: records
  implementation: python://pandas.DataFrame.to_dict
  inputs:
    In_Trial_List:
      source: $trial_list
      parameter: self
  outputs:
    Out_Trials:
      target: $trials
```

## Arguments

- The element's `additionalArguments` mapping holds the call's keyword arguments, and its `args` the positional ones.
- An argument that is one [placeholder](../../docs/reference.qmd#placeholders), `{split.train}`, passes the value it
  cites rather than its text.

## Data

A data element's `uri` says how its value is loaded and saved, by the `format` it declares or its suffix: `parquet`,
`csv`, `json`, `joblib`, or `jsonl`.

- A `jsonl` file is one JSON record per line. It loads as a flat table, where a nested key becomes an `a.b` column
  (so `context.subject` groups), and saves with `orient="records"`.
- A `csv` whose bound `studyflow:Schema` gives a CSVW column a `separator` reads that column's cells as lists, as
  CSVW reads a list-valued cell: `left right` with `separator: " "` is `["left", "right"]`.
- One record (a mapping) written to a `jsonl` data store (a `Dataset`) is appended to it as a line, as a trial log
  grows. A step that runs once per subject, in a pool of several instances or a loop, leaves one line per subject,
  and the store's value stays the file, every line of it, rather than that record.
- Before its first line, a store that a step of the study writes reads as a table with no row and the columns of
  the `studyflow:Schema` bound to it (CSVW `tableSchema.columns`), so a step that matches or groups on them finds
  nothing rather than failing. A missing store that no step writes is a boundary input, and fails as one.
- A call that raises `KeyError` for a column the step names and a DataFrame it received lacks fails with
  `reads column 'X', which the table does not have (closest: 'Y')`.

## Pinned versions

A version after `@` pins the implementation: `python://sklearn.svm.SVC@1.7`.

- The distribution that provides the implementation's top-level module (for the standard library, Python itself)
  must be installed at a version whose components start with the pin's, so `1.7` holds for 1.7.2 and not for 1.70.
- A mismatch, or no metadata to compare, fails the step with a message naming both.
- A step that runs hands back what provided its implementation, for the record only
  ([the contract](../../packages/runtime-local/CONTRACT.md)): `record: {"version": "scikit-learn 1.7.2"}`, or null
  when no metadata names one.

## Results

- A count, a share or a yes/no made with NumPy or pandas reaches the study as a plain number, alone or in a list or a
  mapping. What the study cannot hold whole, such as a table, goes on to the next Python step only; a
  `transformation` takes the number a decision reads from it.
- A NaN or infinite number in what a call hands back (the p-value of a test that could not run) reaches the walk as
  null, since JSON has neither. The step's answer reaches the walk, and a decision that reads that number finds no
  value.
- An output edge's `transformation` reads a table's column by name before an attribute, so
  `{statistic: result.T[1], pvalue: result.p_unc[1]}` takes the numbers a decision reads from the one-row table a
  test returns. `examples/within_subject_tests.studyflow.yaml` decides one question by p and one by a Bayes factor
  this way.
- A column indexed by labels reads a row by its label, so `result.test_accuracy.mean` of a `describe()` table is
  the mean, as the gate of `examples/sklearn_pipeline.studyflow.yaml` reads it.

`test_local.py` is the runner's self-check.
