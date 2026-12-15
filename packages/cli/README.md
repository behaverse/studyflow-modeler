# @behaverse/studyflow-cli

`studyflow` is the command-line tool for studyflow diagrams: convert between `.studyflow.yaml`, BPMN XML, PNG, SVG and TIFF; validate; inspect; execute; and open the offline modeler app.

## Install

```bash
brew trust https://github.com/behaverse/studyflow-modeler   # Homebrew 6 loads a third-party tap only once trusted
brew tap behaverse/studyflow https://github.com/behaverse/studyflow-modeler
brew install studyflow
```

From a checkout (`run` needs `uv` on PATH):

```bash
npm run build
node packages/cli/dist/studyflow.mjs --help
```

## Use

```bash
studyflow validate study.studyflow.yaml --strict
studyflow convert study.studyflow.yaml study.studyflow.png   # into that picture; --modeler draws a new one (in a checkout)
studyflow convert study.studyflow.png study.studyflow.tif    # the PNG's pixels as the LZW TIFF a journal takes, at its print size (--dpi for another), the study inside
studyflow info study.studyflow.yaml --json
studyflow ui study.studyflow.png                # the desktop app on that file; a blank canvas without one
studyflow run plugins/python/examples/sklearn_pipeline.studyflow.yaml   # the run folder keeps the study as YAML, stamped
studyflow run ~/.studyflow/runs/*/sklearn_pipeline.studyflow.yaml --from <ref>   # re-run from an earlier step; --fresh for all
studyflow run study.studyflow.yaml --author 'Ada Lovelace <ada@example.org>'   # the run's commits and record name her; without it, no one
studyflow run study.studyflow.yaml --data-outside-history   # the run's history holds the study and each data file's SHA-256, not the data
studyflow run plugins/reachy/examples/reachy_session.studyflow.yaml --option auto   # every task answered by a bot
studyflow prov ~/.studyflow/runs/<run> run.ttl   # the run's record as W3C PROV-O
studyflow crate ~/.studyflow/runs/<run> crate/ --license CC-BY-4.0   # the run and its files as a Workflow Run RO-Crate, to deposit
studyflow ocel ~/.studyflow/runs/<run> run.ocel.json   # the record as an OCEL 2.0 event log, for process mining
```

`validate` checks the plan:

- its edges join what they may: sequence flows between the steps of one process or sub-process, data associations between data and a step, a property used only inside the scope declaring it, a data store only through a reference to it;
- it is sound: each step on a path from a start event to an end event;
- no complex gateway splits, as the walk reads no activation rule;
- a step reading data bound to a schema names only that schema's columns;
- a material the study registers by its content (a trial list's `digest`, the consent form's `consentFormDigest`) still holds it, read beside the study or fetched; the error names the content's digest to register.

In a file a run has stamped, it also checks that the counts balance at every node, that the protocol is still the one the run recorded (the digest `studyflow info` shows), and that a concealed allocation's revealed seed is the one its `seedDigest` registered.

`run` does not start a study that fails a plan check or whose registered material changed.
A local study it walks itself (the local runtime is part of this CLI), recording the digest and `studyflow-cli/<version>` with the run.

`studyflow <command> --help` lists the options.
Behaverse (Unity) tasks need the WebGL build at `UNITY_BUILD_PATH`; in a checkout, the `assessment-unity` repo beside this one is found by itself.
How a plugin executes elements is in [packages/runtime-local/CONTRACT.md](../../packages/runtime-local/CONTRACT.md).

## Release

```bash
npm run release                 # the next version; `-- 26.10.1` for a given one, `-- --local` for a local brew install
npm run release:schemas         # that release's schemas to behaverse/schemas; `-- 26.10.1` for another release's
```

Needs a clean `main` on macOS and `gh` logged in (`bun` comes with the dev dependencies).
Versions are `YY.M.N`, one for the app and every schema a plugin ships.
The release writes the version into each, checks, builds, cross-compiles, writes the tarballs and `Formula/studyflow.rb`, then commits, tags, pushes, and creates the GitHub release; a failure before the commit puts the tree back.
The deploy workflow publishes the webapp from the tag.

`release:schemas` publishes a release's schemas when you choose to, read from its tag, and needs `gh` logged in as an account that can push to behaverse/schemas.
It commits them alone on top of that repository's latest main: the core as `studyflow/studyflow.moddle.yaml`, each plugin's as `studyflow/plugins/<name>.moddle.yaml`, and the set again as `studyflow/versions/vYY.M.N/`, tagged `studyflow-vYY.M.N`.
A release whose schemas are there already is left as it is.
