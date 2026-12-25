import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';
import * as yaml from 'js-yaml';

import { xmlToStudy } from '@core/document';
import { stateOf } from '@core/engine';
import type { Element } from '@core/model/index';
import { freshMetamodel, studyModel, xmlOf } from '@tests/schemas';
import { RUNNER_SDK } from '@tests/utils';

/** How the study is walked is pinned in packages/core/tests/engine.unit.spec.ts. */

/** Built once per worker. No shipped plugin is beside this copy, so a test names the runners it needs (`--runner`,
 * `STUDYFLOW_<NAME>_PY`). */
const BIN = (() => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-cli-'));
  execFileSync(process.execPath, [path.join(process.cwd(), 'node_modules/vite/bin/vite.js'), 'build', 'packages/cli', '--outDir', out, '--logLevel', 'error'], { stdio: 'pipe' });
  return path.join(out, 'studyflow.mjs');
})();
// No plugin is beside the built copy either, nor the SDK, so a runner is given it as the local runtime would.
const ENV = { ...process.env, STUDYFLOW_HOME: path.dirname(BIN), PYTHONPATH: RUNNER_SDK };
const PYTHON = path.resolve(__dirname, '../../../plugins/python/local.py');

function hasUv(): boolean {
  try {
    execFileSync('uv', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** The runs' own records, on the study's root. */
async function runRecords(file: string): Promise<Element[]> {
  const model = await xmlToStudy(fs.readFileSync(file, 'utf8'), freshMetamodel());
  return model.entries(model.primaryRoot()!).filter((entry) => entry.type === 'prov:Activity');
}

function archivedState(file: string): any {
  const xml = fs.readFileSync(file, 'utf8');
  const body = xml.match(/<studyflow:state>(.*?)<\/studyflow:state>/s)?.[1] ?? '{}';
  return JSON.parse(body.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
}

/** The nodes where a finished run's counts break flow conservation. */
async function unconserved(xml: string, reached: Record<string, number>): Promise<string[]> {
  const model = await xmlToStudy(xml, freshMetamodel());
  const all: Element[] = [];
  const collect = (container: Element): void => {
    for (const element of (container.flowElements ?? []) as Element[]) {
      all.push(element);
      collect(element);
    }
  };
  model.study.roots.forEach(collect);
  const taken = (elements: Element[]) => elements.reduce((sum, element) => sum + (reached[element.id!] ?? 0), 0);
  const flows = all.filter((element) => model.host(element) === 'bpmn:SequenceFlow');
  return all.filter((element) => model.isA(element, 'bpmn:FlowNode')).flatMap((node) => {
    const type = model.host(node);
    const into = taken(flows.filter((flow) => flow.targetRef === node.id));
    const out = taken(flows.filter((flow) => flow.sourceRef === node.id)) + taken(all.filter((event) => event.attachedToRef === node.id));
    return [
      ...(['bpmn:StartEvent', 'bpmn:BoundaryEvent'].includes(type) || taken([node]) === into ? [] : [`${node.id} in`]),
      ...(type === 'bpmn:EndEvent' || taken([node]) === out ? [] : [`${node.id} out`]),
    ];
  });
}

test.describe('the state a run keeps', () => {
  test('stamps the run on the study\'s root and counts reaches; a re-run counts again from where the run it redoes started', async () => {
    const xml = await xmlOf(`id: reach
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
S:
  type: Process
  properties:
    P_Runs:
      name: runs
      value: "0"
  flowElements:
    Start:
      type: StartEvent
    Done:
      type: EndEvent
      name: Excluded (n={count})
      properties:
        P_Count:
          name: count
          value: "0"
    F1: Start -> Done
`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-run-'));
    const plan = path.join(dir, 'reach.bpmn');
    fs.writeFileSync(plan, xml);
    const run = (file: string) =>
      execFileSync(process.execPath, [BIN, 'run', file, '--repo', path.join(dir, 'run'), '--quiet'], {
        cwd: dir, stdio: 'pipe', env: ENV,
      });

    run(plan);
    const archived = path.join(dir, 'run', 'reach.bpmn');
    const first = archivedState(archived);
    expect(await runRecords(archived)).toEqual([expect.objectContaining({ action: 'executed', run: 'run', with: expect.stringMatching(/^studyflow-cli\//) })]);
    // A sequence flow counts as it is taken, the way a node counts its visits.
    expect(first._meta.reached).toEqual({ Start: 1, F1: 1, Done: 1 });
    expect(first.S.runs).toBe(0);
    expect(first.Done).toEqual({ count: 0 });

    run(archived);
    const second = archivedState(archived);
    expect(await runRecords(archived)).toHaveLength(2);
    expect(second._meta.reached).toEqual({ Start: 1, F1: 1, Done: 1 });
    // `events.jsonl`, the record, holds both runs' events, and the state the study keeps is read off them.
    const events = fs.readFileSync(path.join(dir, 'run', 'events.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(events.filter((event) => event.event === 'started')).toHaveLength(2);
    // Each run's events lie between its `started` and its `finished`, the property a study keeps included.
    expect(events.filter((_, at) => at === 0 || events[at - 1].event === 'finished').map((event) => event.event)).toEqual(['started', 'started']);
    expect(stateOf(events)).toEqual(second);
  });

  test('names its --author on its commits and its record, and without one no one, never this machine\'s user', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-author-'));
    fs.writeFileSync(path.join(dir, 'plain.studyflow.yaml'), 'id: plain\ndefinitions:\n  targetNamespace: http://bpmn.io/schema/bpmn\nS:\n  type: Process\n  flowElements:\n    Start: { type: StartEvent }\n    Done: { type: EndEvent }\n    F1: Start -> Done\n');
    const repo = path.join(dir, 'run');
    const archived = path.join(repo, 'plain.studyflow.yaml');
    const run = (file: string, ...extra: string[]) => execFileSync(process.execPath, [BIN, 'run', file, '--repo', repo, '--quiet', ...extra], { cwd: dir, stdio: 'pipe', env: ENV });
    const named = () => execFileSync('git', ['-C', repo, 'log', '-1', '--format=%an <%ae>|%cn <%ce>|%(trailers:key=Prov-Who,valueonly,separator=)'], { encoding: 'utf8' }).trim();
    run('plain.studyflow.yaml');
    expect(named()).toBe('studyflow-runner <studyflow-runner@studyflow.invalid>|studyflow-runner <studyflow-runner@studyflow.invalid>|');
    run(archived, '--author', 'Ada Lovelace <ada@example.org>');
    expect(named()).toBe('Ada Lovelace <ada@example.org>|Ada Lovelace <ada@example.org>|Ada Lovelace <ada@example.org>');
    expect((yaml.load(fs.readFileSync(archived, 'utf8')) as any).S.extensions['prov:Activity'].map((entry: { who?: string }) => entry.who)).toEqual([undefined, 'Ada Lovelace <ada@example.org>']);
    // Nor does the repository's own config name anyone, for a commit made there by hand.
    expect(spawnSync('git', ['-C', repo, 'config', '--local', 'user.name']).status).toBe(1);
  });

  test('a split\'s branches are walked at once and joined, and the counts the run keeps balance', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-split-'));
    const plan = path.join(dir, 'split.bpmn');
    fs.writeFileSync(plan, await xmlOf(`id: split
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
S:
  type: Process
  flowElements:
    Start: { type: StartEvent }
    Split: { type: ParallelGateway }
    A: { type: Task }
    B: { type: Task }
    Join: { type: ParallelGateway }
    End: { type: EndEvent }
    F1: Start -> Split
    F2: Split -> A
    F3: Split -> B
    F4: A -> Join
    F5: B -> Join
    F6: Join -> End
`));
    execFileSync(process.execPath, [BIN, 'run', plan, '--repo', path.join(dir, 'run'), '--quiet'], { cwd: dir, stdio: 'pipe', env: ENV });
    const archived = path.join(dir, 'run', 'split.bpmn');
    const { reached } = archivedState(archived)._meta;
    expect([reached.Split, reached.A, reached.B, reached.Join, reached.End]).toEqual([1, 1, 1, 2, 1]);
    expect(execFileSync(process.execPath, [BIN, 'validate', archived], { cwd: dir, env: ENV, stdio: 'pipe' }).toString()).toContain(': OK');
  });

  test('a re-run of several subjects draws the arms the run it redoes drew', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-arms-'));
    fs.writeFileSync(path.join(dir, 'arms.studyflow.yaml'), `id: arms
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
C:
  type: Collaboration
  extensionElements:
    - type: studyflow:Study
      seed: "7"
  participants:
    Subject: { name: Each subject, participantMultiplicity: { maximum: 4 }, processRef: P }
P:
  type: Process
  flowElements:
    Start: { type: StartEvent }
    Arm:
      type: ExclusiveGateway
      extensionElements:
        - type: cognitive:RandomGateway
          algorithm: block
          allocationRatio: "1:1"
      default: To_B
    A: { type: EndEvent }
    B: { type: EndEvent }
    F0: Start -> Arm
    To_A: Arm -> A
    To_B: Arm -> B
`);
    const arms = (file: string): string[] => {
      execFileSync(process.execPath, [BIN, 'run', file, '--repo', path.join(dir, 'run'), '--quiet'], { cwd: dir, stdio: 'pipe', env: ENV });
      return [...fs.readFileSync(path.join(dir, 'run', 'studyflow.log'), 'utf8').matchAll(/→ (To_[AB])/g)].map((match) => match[1]);
    };
    const first = arms('arms.studyflow.yaml');
    expect(first).toHaveLength(4);
    // Each participant draws for itself, so a re-run draws the same four arms.
    expect(arms(path.join(dir, 'run', 'arms.studyflow.yaml'))).toEqual(first);
  });

  test('a concealed allocation runs on the seed it is given, which the executed copy reveals and a re-run reads back', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-concealed-'));
    const seed = '0123456789abcdef0123456789abcdef';
    fs.writeFileSync(path.join(dir, 'allocation.seed'), `${seed}\n`);
    fs.writeFileSync(path.join(dir, 'arms.studyflow.yaml'), `id: arms
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
C:
  type: Collaboration
  extensionElements:
    - type: studyflow:Study
      seed: "7"
  participants:
    Subject: { name: Each subject, participantMultiplicity: { maximum: 4 }, processRef: P }
P:
  type: Process
  flowElements:
    Start: { type: StartEvent }
    Arm:
      type: ExclusiveGateway
      extensionElements:
        - type: cognitive:RandomGateway
          algorithm: block
          seedDigest: sha256:${createHash('sha256').update(seed).digest('hex')}
      default: To_B
    A: { type: EndEvent }
    B: { type: EndEvent }
    F0: Start -> Arm
    To_A: Arm -> A
    To_B: Arm -> B
`);
    const run = (file: string, ...extra: string[]) => spawnSync(process.execPath, [BIN, 'run', file, '--repo', path.join(dir, 'run'), '--quiet', ...extra], { cwd: dir, env: ENV });
    const arms = (): string[] => [...fs.readFileSync(path.join(dir, 'run', 'studyflow.log'), 'utf8').matchAll(/→ (To_[AB])/g)].map((match) => match[1]);
    // Without its seed the run cannot draw; with it, read from a file, it does, and validate holds the seed the executed
    // copy shows against the registered digest.
    const refused = run('arms.studyflow.yaml');
    expect(refused.status).not.toBe(0);
    expect(refused.stderr.toString()).toContain('conceals its allocation');
    expect(run('arms.studyflow.yaml', '--allocation-seed', 'Arm=@allocation.seed').status).toBe(0);
    const first = arms();
    expect(first).toHaveLength(4);
    const archived = path.join(dir, 'run', 'arms.studyflow.yaml');
    expect(fs.readFileSync(archived, 'utf8')).toMatch(new RegExp(`allocationSeed: "?${seed}"?`));
    expect(execFileSync(process.execPath, [BIN, 'validate', archived], { cwd: dir, env: ENV, stdio: 'pipe' }).toString()).toContain("allocation seed of 'Arm' matches its registered digest");
    // The executed copy carries the seed, so a re-run of it draws the same arms without being given it again.
    expect(run(archived).status).toBe(0);
    expect(arms()).toEqual(first);
  });
});

test.describe('the executed copy', () => {
  test('of a YAML study is its text, every line, with the run\'s records and state added, and a re-run of it replaces only those', () => {
    const registered = `# Registered before the run. This comment, the folded text and the mapping in braces stay in the executed copy.
id: copy
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
S:
  type: Process
  name: Two steps
  documentation: >-
    A description folded where its author broke the line,
    not where the writer would.
  flowElements:
    Start:
      type: StartEvent
    W:
      type: Task
      name: Work  # a comment on its line
      additionalArguments: {arm: standard, n: 2}
    Done:
      type: EndEvent
    F1: Start -> W
    F2: W -> Done
`;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-copy-'));
    fs.writeFileSync(path.join(dir, 'copy.studyflow.yaml'), registered);
    const repo = path.join(dir, 'run');
    const archived = path.join(repo, 'copy.studyflow.yaml');
    const run = (file: string) => execFileSync(process.execPath, [BIN, 'run', file, '--repo', repo, '--quiet'], { cwd: dir, stdio: 'pipe', env: ENV });
    /** The lines of the registered text a line diff to `text` removes: none when the run only added lines. */
    const removed = (text: string): string[] => {
      const lines = text.split('\n');
      let at = 0;
      return registered.split('\n').filter((line) => {
        while (at < lines.length && lines[at] !== line) at += 1;
        return at++ >= lines.length;
      });
    };

    run('copy.studyflow.yaml');
    expect(removed(fs.readFileSync(archived, 'utf8'))).toEqual([]);
    // The run's first commit holds the registered text, with the run's own record on the study's root.
    const first = execFileSync('git', ['-C', repo, 'rev-list', '--max-parents=0', 'HEAD'], { encoding: 'utf8' }).trim();
    const started = execFileSync('git', ['-C', repo, 'show', `${first}:copy.studyflow.yaml`], { encoding: 'utf8' });
    expect(started.replace(/^ {2}extensions:\n {4}prov:Activity:\n {6}- \{action: executed, .*\}\n/m, '')).toBe(registered);
    expect(execFileSync(process.execPath, [BIN, 'validate', archived], { cwd: dir, env: ENV, stdio: 'pipe' }).toString())
      .toMatch(/protocol matches run run \(.*\); its state is its record's/);

    // A re-run of the copy replaces what the run before it added, so no record is there twice.
    run(archived);
    const again = fs.readFileSync(archived, 'utf8');
    expect(removed(again)).toEqual([]);
    const { S } = yaml.load(again) as any;
    expect(S.flowElements.Start.extensions['prov:Activity'].map((entry: { action: string }) => entry.action)).toEqual(['executed']);
    expect(S.extensions['prov:Activity']).toHaveLength(2);
  });
});

test.describe('a re-run', () => {
  test('counts each sequence flow it takes, so a node is reached as often as its flows bring it in and take it out', async () => {
    // A gateway that loops back twice, a step that leaves at its boundary event the second time, and a default flow
    // never taken. Run again from its record, the gateway before the loop replays its decision, and that flow counts too.
    const xml = await xmlOf(`id: conserve
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
S:
  type: Process
  flowElements:
    Start:
      type: StartEvent
    Way:
      type: ExclusiveGateway
      default: F_In
    Gate:
      type: ExclusiveGateway
      default: F_Skip
    Try:
      type: Task
    Enough:
      type: BoundaryEvent
      attachedToRef: Try
      eventDefinitions:
        Cond_Enough:
          type: ConditionalEventDefinition
          condition: state._meta.reached.Try >= 2
    Out:
      type: EndEvent
    Skipped:
      type: EndEvent
    F1: Start -> Way
    F_In: Way -> Gate
    F_Try:
      type: SequenceFlow
      sourceRef: Gate
      targetRef: Try
      conditionExpression: state._meta.reached.Gate < 3
    F_Skip: Gate -> Skipped
    F_Back: Try -> Gate
    F_Out: Enough -> Out
`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-conserve-'));
    fs.writeFileSync(path.join(dir, 'conserve.bpmn'), xml);
    const archived = path.join(dir, 'run', 'conserve.bpmn');
    const run = (plan: string, ...args: string[]) => execFileSync(process.execPath, [BIN, 'run', plan, '--repo', path.join(dir, 'run'), '--quiet', ...args], {
      cwd: dir, stdio: 'pipe', env: ENV,
    });

    // The steps the loop reaches are pinned by packages/core/tests/engine.unit.spec.ts, on this study.
    run(path.join(dir, 'conserve.bpmn'));
    expect(await unconserved(xml, archivedState(archived)._meta.reached)).toEqual([]);

    // The loop walks again, as a record keeps its last pass only.
    run(archived);
    expect(fs.readFileSync(path.join(dir, 'run', 'studyflow.log'), 'utf8').match(/↻ .*/g)).toEqual(['↻ Way → F_In  (decision from run run)']);
    expect(archivedState(archived)._meta.reached).toMatchObject({ Gate: 2, Try: 2, Out: 1 });
    expect(await unconserved(xml, archivedState(archived)._meta.reached)).toEqual([]);

    // `--fresh` ignores the records: the gateway decides again.
    run(archived, '--fresh');
    expect(fs.readFileSync(path.join(dir, 'run', 'studyflow.log'), 'utf8')).not.toContain('↻');
  });

  test('--from a step redoes it and every step after it, and reuses the steps before it', async () => {
    const xml = await xmlOf(`id: again
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
S:
  type: Process
  flowElements:
    Start:
      type: StartEvent
    W:
      type: Task
    A:
      type: Task
    B:
      type: Task
    Done:
      type: EndEvent
    F1: Start -> W
    F2: W -> A
    F3: A -> B
    F4: B -> Done
`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-run-'));
    fs.writeFileSync(path.join(dir, 'again.bpmn'), xml);
    const repo = path.join(dir, 'run');
    const run = (plan: string, ...args: string[]) => execFileSync(process.execPath, [BIN, 'run', plan, '--quiet', ...args], {
      cwd: dir, stdio: 'pipe', env: ENV,
    });
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
    run(path.join(dir, 'again.bpmn'), '--repo', repo);
    // None of these steps leaves a file behind, so only their records can tell the re-run what the branch took away.
    const from = git('log', '--format=%h', '--grep=^executed A$');
    run(path.join(repo, 'again.bpmn'), '--from', from);
    expect(git('log', '--format=%s', `${from}^..HEAD`).split('\n')).toEqual(
      expect.arrayContaining(['skipped W (run run)', 'executed A', 'executed B']),
    );
  });

  test('an invalidated record makes the next run branch at its step\'s commit, the furthest back of them, redo every step from there, and reuse the steps before it', () => {
    // C is written before A, so the furthest back is not the first marker read.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-invalidated-'));
    fs.writeFileSync(path.join(dir, 'steps.studyflow.yaml'), `id: steps
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
S:
  type: Process
  flowElements:
    Start: { type: StartEvent }
    W: { type: Task }
    C: { type: Task }
    B: { type: Task }
    A: { type: Task }
    Done: { type: EndEvent }
    F1: Start -> W
    F2: W -> A
    F3: A -> B
    F4: B -> C
    F5: C -> Done
`);
    const repo = path.join(dir, 'run');
    const archived = path.join(repo, 'steps.studyflow.yaml');
    const run = (plan: string) => execFileSync(process.execPath, [BIN, 'run', plan, '--repo', repo, '--quiet'], { cwd: dir, stdio: 'pipe', env: ENV });
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
    run(path.join(dir, 'steps.studyflow.yaml'));
    // A's and C's records are voided, as the modeler's provenance view voids one: a marker naming the record's `when`.
    const study = yaml.load(fs.readFileSync(archived, 'utf8')) as any;
    for (const id of ['A', 'C']) {
      const records = study.S.flowElements[id].extensions['prov:Activity'];
      records.push({ action: 'invalidated', when: '2026-10-02T12:00:00.000+02:00', what: records[0].when, run: 'run' });
    }
    fs.writeFileSync(archived, yaml.dump(study));
    const madeA = git('log', '--format=%H', '--grep=^executed A$');

    run(archived);
    expect(fs.readFileSync(path.join(repo, 'studyflow.log'), 'utf8')).toContain(`at the parent of ${madeA}`);
    // The first run's branch is `main`; this one's holds only what it did.
    expect(git('log', '--reverse', '--format=%s', 'main..HEAD').split('\n').filter((subject) => /^(executed|skipped) /.test(subject)))
      .toEqual(['skipped W (run run)', 'executed A', 'executed B', 'executed C']);
  });

  test('re-runs the step whose drawing, or whose input file, has changed since its record', () => {
    // Raw XML: this needs `studyflow:uri` on a data object and `additionalArguments` on a task.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" id="D" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="P">
    <bpmn:startEvent id="S"><bpmn:outgoing>F1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="Read"><bpmn:incoming>F1</bpmn:incoming><bpmn:outgoing>F2</bpmn:outgoing>
      <bpmn:dataInputAssociation id="In_X"><bpmn:sourceRef>X</bpmn:sourceRef></bpmn:dataInputAssociation>
    </bpmn:task>
    <bpmn:dataObjectReference id="X" name="inputs" studyflow:uri="x.json"/>
    <bpmn:task id="Tune" studyflow:additionalArguments="speed: 20"><bpmn:incoming>F2</bpmn:incoming><bpmn:outgoing>F3</bpmn:outgoing>
    </bpmn:task>
    <bpmn:endEvent id="E"><bpmn:incoming>F3</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="Read"/>
    <bpmn:sequenceFlow id="F2" sourceRef="Read" targetRef="Tune"/>
    <bpmn:sequenceFlow id="F3" sourceRef="Tune" targetRef="E"/>
  </bpmn:process>
</bpmn:definitions>`;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-digest-'));
    const repo = path.join(dir, 'run');
    const stamped = path.join(repo, 'p.bpmn');
    fs.writeFileSync(path.join(dir, 'p.bpmn'), xml);
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
    const run = (plan: string, ...args: string[]) => execFileSync(process.execPath, [BIN, 'run', plan, '--quiet', ...args], {
      cwd: dir, stdio: 'pipe', env: ENV,
    });
    const since = (mark: string) => git('log', '--format=%s', `${mark}..HEAD`).split('\n');

    run(path.join(dir, 'p.bpmn'), '--repo', repo);
    fs.writeFileSync(path.join(repo, 'x.json'), '[1]');  // what a run reads lives in its repository
    run(stamped);  // the file arrived, so Read runs once more and records what it read

    let mark = git('rev-parse', 'HEAD');
    fs.writeFileSync(path.join(repo, 'x.json'), '[1, 2]');
    run(stamped);
    expect(since(mark)).toEqual(expect.arrayContaining(['executed Read', 'skipped Tune (run run)']));

    mark = git('rev-parse', 'HEAD');
    fs.writeFileSync(stamped, fs.readFileSync(stamped, 'utf8').replace('speed: 20', 'speed: 40'));
    run(stamped);
    expect(since(mark)).toEqual(expect.arrayContaining(['executed Tune', 'skipped Read (run run)']));
  });

  test('a re-run redoes, transitively, every step that reads what it re-made, and the step whose in-memory value one of them reads; the rest is reused, and each data edge names the commit its step read or wrote at', () => {
    test.skip(!hasPython(), 'python3 is not on PATH');
    // Make writes a.json, Scale reads it into b.json, and Report reads b.json, cites a.json in its arguments, and reads the
    // count Count holds in memory only, which Note reads too.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-taint-'));
    fs.writeFileSync(path.join(dir, 'chain.studyflow.yaml'), `id: chain
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
P:
  type: Process
  flowElements:
    Start: { type: StartEvent }
    Count:
      type: Task
      dataOutputAssociations: { Out_N: { targetRef: N } }
    N: { type: DataObjectReference }
    Note:
      type: Task
      dataInputAssociations: { In_N: { sourceRef: [N] } }
    Make:
      type: Task
      additionalArguments: { value: 1 }
      dataOutputAssociations: { Out_A: { targetRef: A } }
    A: { type: DataObjectReference, uri: a.json }
    Scale:
      type: Task
      additionalArguments: { times: 10 }
      dataInputAssociations: { In_A: { sourceRef: [A] } }
      dataOutputAssociations: { Out_B: { targetRef: B } }
    B: { type: DataObjectReference, uri: b.json }
    Report:
      type: Task
      additionalArguments: { of: "{A}" }
      dataInputAssociations: { In_B: { sourceRef: [B] }, In_N2: { sourceRef: [N] } }
      dataOutputAssociations: { Out_R: { targetRef: R } }
    R: { type: DataObjectReference, uri: r.json }
    Done: { type: EndEvent }
    F1: Start -> Count
    F2: Count -> Note
    F3: Note -> Make
    F4: Make -> Scale
    F5: Scale -> Report
    F6: Report -> Done
`);
    writeRunner(path.join(dir, 'fake.py'), "{'elements': ['Count', 'Note', 'Make', 'Scale', 'Report'], 'live': False}", [
      "load = lambda name: json.load(open(step.run_dir / name))",
      "save = lambda name, value: json.dump(value, open(step.run_dir / name, 'w'))",
      "if step.id == 'Count': step.bind('N', 2)",
      "given = lambda: int(step.element['additionalArguments'].split(':')[1])",
      "if step.id == 'Make': save('a.json', given())",
      "if step.id == 'Scale': save('b.json', load('a.json') * given())",
      "if step.id == 'Report': save('r.json', [load('b.json'), step.values.get('N')])",
    ]);
    const repo = path.join(dir, 'run');
    const archived = path.join(repo, 'chain.studyflow.yaml');
    const run = (plan: string) => execFileSync(process.execPath, [BIN, 'run', plan, '--repo', repo, '--quiet', '--runner', `fake=python3 ${path.join(dir, 'fake.py')}`], {
      cwd: dir, stdio: 'pipe', env: ENV,
    });
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
    const edited = (from: string, to: string) => {
      const mark = git('rev-parse', 'HEAD');
      fs.writeFileSync(archived, fs.readFileSync(archived, 'utf8').replace(from, to));
      run(archived);
      return git('log', '--reverse', '--format=%s', `${mark}..HEAD`).split('\n').filter((subject) => /^(executed|skipped) /.test(subject));
    };
    run(path.join(dir, 'chain.studyflow.yaml'));

    // Scale and Report read what Make re-made, one after the other; Count re-makes the count Report reads, which a
    // skipped step would not have bound; Note reads only that count, the same again, and is reused.
    expect(edited('value: 1', 'value: 2')).toEqual(['executed Count', 'skipped Note (run run)', 'executed Make', 'executed Scale', 'executed Report']);
    expect(JSON.parse(fs.readFileSync(path.join(repo, 'r.json'), 'utf8'))).toEqual([20, 2]);
    // A data edge's record names its step's commit; a reused step's edges keep the record of the run that did the work.
    const kept = studyModel(fs.readFileSync(archived, 'utf8'));
    const records = (id: string) => kept.entries(kept.get(id)!).filter((entry) => entry.type === 'prov:Activity');
    const commit = (step: string) => records(step).findLast((entry) => entry.action === 'executed')?.commit;
    const edges = (...ids: string[]) => ids.map((id) => records(id).map(({ action, what }) => [action, what]));
    expect(edges('In_A', 'Out_B', 'In_N')).toEqual([[['read', commit('Scale')]], [['wrote', commit('Scale')]], [['read', commit('Note')]]]);
    expect(commit('Scale')).not.toBe(commit('Note'));

    // Make left what Scale and Report read of it in a file, so it is skipped.
    expect(edited('times: 10', 'times: 30')).toEqual(['executed Count', 'skipped Note (run run)', 'skipped Make (run run)', 'executed Scale', 'executed Report']);
    expect(JSON.parse(fs.readFileSync(path.join(repo, 'r.json'), 'utf8'))).toEqual([60, 2]);
  });

  test('a re-run gives back what a skipped step wrote into the state, and a gateway edited since decides again on it, once the step whose in-memory value it reads has made that value again', () => {
    test.skip(!hasPython(), 'python3 is not on PATH');
    // Enough reads n, which Count writes into a data store, and m, which Weigh holds in memory only.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-given-back-'));
    fs.writeFileSync(path.join(dir, 'gate.studyflow.yaml'), `id: gate
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
N_Store: { type: DataStore, name: n, value: 0 }
P:
  type: Process
  flowElements:
    Start: { type: StartEvent }
    Count:
      type: Task
      dataOutputAssociations: { Out_N: { targetRef: N } }
    N: { type: DataStoreReference, name: n, dataStoreRef: N_Store }
    Weigh:
      type: Task
      additionalArguments: { value: 3 }
      dataOutputAssociations: { Out_M: { targetRef: M } }
    M: { type: DataObjectReference, name: m }
    Enough: { type: ExclusiveGateway, default: F_Few }
    Many: { type: EndEvent }
    Few: { type: EndEvent }
    F1: Start -> Count
    F2: Count -> Weigh
    F3: Weigh -> Enough
    F_Many: { type: SequenceFlow, sourceRef: Enough, targetRef: Many, conditionExpression: n >= 5 and m >= 3 }
    F_Few: Enough -> Few
`);
    writeRunner(path.join(dir, 'fake.py'), "{'elements': ['Count', 'Weigh'], 'live': False}", [
      "if step.id == 'Count': step.bind('N', 7)",
      "if step.id == 'Weigh': step.bind('M', int(step.element['additionalArguments'].split(':')[1]))",
    ]);
    const repo = path.join(dir, 'run');
    const archived = path.join(repo, 'gate.studyflow.yaml');
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
    const run = (plan: string, ...args: string[]) => execFileSync(process.execPath, [BIN, 'run', plan, '--repo', repo, '--quiet', '--runner', `fake=python3 ${path.join(dir, 'fake.py')}`, ...args], {
      cwd: dir, stdio: 'pipe', env: ENV,
    });
    const again = (...args: string[]) => {
      const mark = git('rev-parse', 'HEAD');
      run(archived, ...args);
      return git('log', '--reverse', '--format=%s', `${mark}..HEAD`).split('\n').filter((subject) => /^(executed|skipped) /.test(subject));
    };
    const edit = (from: string, to: string) => fs.writeFileSync(archived, fs.readFileSync(archived, 'utf8').replace(from, to));
    const n = () => (yaml.load(fs.readFileSync(archived, 'utf8')) as any).state.N_Store;

    run(path.join(dir, 'gate.studyflow.yaml'));
    expect(again()).toEqual(['skipped Count (run run)', 'skipped Weigh (run run)', 'skipped Enough (F_Many, run run)']);
    expect(n()).toBe(7);
    // A branch's record starts at the run it redoes, so from here on what Count wrote is read where it was given back.
    expect(again('--from', git('log', '-1', '--format=%h', '--grep=^executed Enough'))).toEqual(['skipped Count (run run)', 'executed Weigh', 'executed Enough: F_Many']);

    edit('n >= 5', 'n >= 6');
    expect(again()).toEqual(['skipped Count (run run)', 'executed Weigh', 'executed Enough: F_Many']);
    expect(n()).toBe(7);

    // Weigh's own edit makes another value, which the gateway reads.
    edit('value: 3', 'value: 1');
    expect(again()).toEqual(['skipped Count (run run)', 'executed Weigh', 'executed Enough: F_Few']);

    // Without the runs' record nothing says what Count wrote, so it runs once more, and the gateway decides on that.
    fs.rmSync(path.join(repo, 'events.jsonl'));
    expect(again()).toEqual(['executed Count', 'executed Weigh', 'executed Enough: F_Few']);
  });
});

/** The contract with partial runners (CONTRACT.md), spoken by runners written with its SDK. */

/** A runner at `file`: what it claims (Python, of `plan`), and the body of its `execute(step)`. */
function writeRunner(file: string, claims: string, body: string[]): void {
  fs.writeFileSync(file, [
    'import json, os, shutil, sys, time',
    'from runner import serve',
    'def execute(step):',
    ...body.map((line) => `    ${line}`),
    `serve(lambda plan: ${claims}, execute)`,
  ].join('\n'));
}

function hasPython(): boolean {
  try {
    execFileSync('python3', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

test.describe('partial runner hand-off', () => {
  test.skip(!hasPython(), 'python3 is not on PATH');

  test('stops a hand-off that outlasts --step-timeout, and fails its step', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-timeout-'));
    fs.writeFileSync(path.join(dir, 'plan.bpmn'), `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="P">
    <bpmn:startEvent id="Start"/>
    <bpmn:task id="Slow"/>
    <bpmn:endEvent id="Done"/>
    <bpmn:sequenceFlow id="F1" sourceRef="Start" targetRef="Slow"/>
    <bpmn:sequenceFlow id="F2" sourceRef="Slow" targetRef="Done"/>
  </bpmn:process>
</bpmn:definitions>`);
    // A runner that does not heed `cancel`: its process is ended a second after it.
    writeRunner(path.join(dir, 'slow.py'), "['Slow']", ['time.sleep(30)']);
    const started = Date.now();
    expect(() => execFileSync(process.execPath, [BIN, 'run', 'plan.bpmn', '--repo', 'run', '--quiet',
      '--runner', `slow=python3 ${path.join(dir, 'slow.py')}`, '--step-timeout', '0.2'],
    { cwd: dir, stdio: 'pipe', env: ENV })).toThrow();
    expect(Date.now() - started).toBeLessThan(20_000);
    expect(fs.readFileSync(path.join(dir, 'run', 'studyflow.log'), 'utf8')).toMatch(/took longer than 0\.2s/);
  });

  test('a timer at a boundary event stops the runner of the step it sits on, and the run goes on from the event', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-timer-'));
    fs.writeFileSync(path.join(dir, 'plan.studyflow.yaml'), `id: timed
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
P:
  type: Process
  flowElements:
    Start: { type: StartEvent }
    Slow: { type: Task }
    TooSlow:
      type: BoundaryEvent
      attachedToRef: Slow
      eventDefinitions:
        Timer: { type: TimerEventDefinition, timeDuration: PT1S }
    Done: { type: EndEvent }
    TimedOut: { type: EndEvent }
    F1: Start -> Slow
    F2: Slow -> Done
    F3: TooSlow -> TimedOut
`);
    // A runner that waits for a message hears `cancel` instead, and ends the step itself.
    writeRunner(path.join(dir, 'slow.py'), "['Slow']", ['step.receive(timeout=30)']);
    const started = Date.now();
    execFileSync(process.execPath, [BIN, 'run', 'plan.studyflow.yaml', '--repo', 'run', '--quiet', '--runner', `slow=python3 ${path.join(dir, 'slow.py')}`],
      { cwd: dir, stdio: 'pipe', env: ENV });
    expect(Date.now() - started).toBeLessThan(20_000);
    const kept = yaml.load(fs.readFileSync(path.join(dir, 'run', 'plan.studyflow.yaml'), 'utf8')) as any;
    expect(kept.state._meta.reached).toMatchObject({ Slow: 1, TooSlow: 1, TimedOut: 1 });
    expect(kept.state._meta.reached.Done).toBeUndefined();
  });

  test('under --clock virtual, weeks between sessions pass at once, and a subject who never replies leaves by the timer at the boundary', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-virtual-'));
    fs.writeFileSync(path.join(dir, 'plan.studyflow.yaml'), `id: retest
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
C:
  type: Collaboration
  participants:
    Subjects:
      name: Subjects
      participantMultiplicity:
        maximum: 3
      processRef: S
    Actor: { type: studyflow:Actor, name: Actor, actorType: software }
S:
  type: Process
  flowElements:
    Start: { type: StartEvent }
    Weeks:
      type: cognitive:Rest
      name: Three weeks
      eventDefinitions:
        Weeks_Timer: { type: TimerEventDefinition, timeDuration: P21D }
    Check: { type: DataObjectReference }
    Return:
      type: cognitive:Questionnaire
      name: Returns for session 2
      instrument: comprehension-check
      participantRef: [Actor]
      dataInputAssociations:
        In_Check: { sourceRef: [Check] }
    Late:
      type: BoundaryEvent
      attachedToRef: Return
      eventDefinitions:
        Late_Timer: { type: TimerEventDefinition, timeDuration: P7D }
    Back: { type: EndEvent }
    Gone: { type: EndEvent }
    F1: Start -> Weeks
    F2: Weeks -> Return
    F3: Return -> Back
    F4: Late -> Gone
`);
    // The actor the band names: the second subject never replies, and the first takes a while to.
    writeRunner(path.join(dir, 'actor.py'), "['Actor']", [
      "subject = step.asker['id'].rsplit('#', 1)[-1]",
      "if subject == '2':",
      '    step.no_reply()',
      '    return None',
      "time.sleep(1.5 if subject == '1' else 0)",
      "return 'READY'",
    ]);
    const started = Date.now();
    execFileSync(process.execPath, [BIN, 'run', 'plan.studyflow.yaml', '--repo', 'run', '--quiet', '--clock', 'virtual',
      '--runner', `actor=python3 ${path.join(dir, 'actor.py')}`], { cwd: dir, stdio: 'pipe', env: ENV });
    expect(Date.now() - started).toBeLessThan(20_000);
    const kept = yaml.load(fs.readFileSync(path.join(dir, 'run', 'plan.studyflow.yaml'), 'utf8')) as any;
    // The slow answer came before the clock could run ahead of it; the subject who never replied left by the boundary.
    expect(kept.state._meta.reached).toMatchObject({ Weeks: 3, Return: 3, Back: 2, Late: 1, Gone: 1 });
    // The run says it ran on the virtual clock, in its own record and its log, and its record is timed by it: each
    // subject's three weeks, and the week the second waited, in virtual time.
    expect(kept.C.extensions['prov:Activity'].at(-1)).toMatchObject({ action: 'executed', clock: 'virtual' });
    expect(fs.readFileSync(path.join(dir, 'run', 'studyflow.log'), 'utf8')).toMatch(/clock\.virtual/);
    const events = fs.readFileSync(path.join(dir, 'run', 'events.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    const DAY = 86_400_000;
    const days = (id: string): number[] => events.filter((event) => event.event === 'executed' && event.id === id && event.entry)
      .map((event) => Math.round(event.entry.durationMs / DAY));
    expect(days('Weeks')).toEqual([21, 21, 21]);
    const span = Date.parse(events.at(-1).at) - Date.parse(events[0].at);
    expect(Math.round(span / DAY)).toBe(3 * 21 + 7);
  });

  test('a runner whose command is not on this machine claims nothing, and the run goes on without it', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-absent-'));
    fs.writeFileSync(path.join(dir, 'plan.studyflow.yaml'), 'id: plain\ndefinitions:\n  targetNamespace: http://bpmn.io/schema/bpmn\nS:\n  type: Process\n  flowElements:\n    Start: { type: StartEvent }\n    Done: { type: EndEvent }\n    F1: Start -> Done\n');
    execFileSync(process.execPath, [BIN, 'run', 'plan.studyflow.yaml', '--repo', 'run', '--quiet', '--runner', 'ghost=no-such-runner-here --serve'],
      { cwd: dir, stdio: 'pipe', env: ENV });
    expect(fs.readFileSync(path.join(dir, 'run', 'studyflow.log'), 'utf8')).toMatch(/WARNING runner\.unavailable\s+the ghost runner needs no-such-runner-here/);
  });

  test('a runner that cannot run the study says why at initialize, and one that never answers, answers too late or speaks another protocol is refused; either way the run stops before the walk, in its words', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-refused-'));
    fs.writeFileSync(path.join(dir, 'plan.studyflow.yaml'), 'id: plain\ndefinitions:\n  targetNamespace: http://bpmn.io/schema/bpmn\nP:\n  type: Process\n  flowElements:\n    Start: { type: StartEvent }\n    Work: { type: Task }\n    Done: { type: EndEvent }\n    F1: Start -> Work\n    F2: Work -> Done\n');
    // Its claims need a build this machine lacks: the SDK answers initialize with what was raised.
    writeRunner(path.join(dir, 'lacking.py'), "open('Build/Task.app') and ['Work']", ['return 1']);
    // A runner of another contract, answering initialize itself.
    fs.writeFileSync(path.join(dir, 'other.py'), [
      'import json, sys',
      'asked = json.loads(sys.stdin.readline())',
      "print(json.dumps({'jsonrpc': '2.0', 'id': asked['id'], 'result': {'protocol': 1, 'elements': ['Work']}}), flush=True)",
    ].join('\n'));
    // A runner that stays up and answers nothing, until it is told to shut down.
    fs.writeFileSync(path.join(dir, 'silent.py'), 'import sys\nfor line in sys.stdin:\n    if \'"shutdown"\' in line:\n        break\n');
    const ROWS: [runner: string, said: string, ...options: string[]][] = [
      [`lacking=python3 ${path.join(dir, 'lacking.py')}`, "the lacking runner cannot run this study: FileNotFoundError: [Errno 2] No such file or directory: 'Build/Task.app'"],
      ['mute=python3 -c "raise SystemExit(3)"', 'the mute runner did not answer initialize (its process ended with code 3): this walk speaks hand-off protocol 3'],
      [`other=python3 ${path.join(dir, 'other.py')}`, 'other speaks hand-off protocol 1; this walk speaks 3'],
      [`silent=python3 ${path.join(dir, 'silent.py')}`, 'the silent runner did not answer initialize (no answer within 1s, the --start-timeout): this walk speaks hand-off protocol 3', '--start-timeout', '1'],
    ];
    for (const [runner, said, ...options] of ROWS) {
      const repo = path.join(dir, runner.slice(0, runner.indexOf('=')));
      // Should the start timeout fail, the walk would wait, and this synchronous call past the test's own timeout.
      const done = spawnSync(process.execPath, [BIN, 'run', 'plan.studyflow.yaml', '--repo', repo, '--quiet', '--runner', runner, ...options], { cwd: dir, env: ENV, encoding: 'utf8', timeout: 20_000 });
      expect(done.status).toBe(1);
      expect(done.stderr).toContain(`error: ${said}`);
      // Nothing was walked: the run's record is empty.
      expect(fs.readFileSync(path.join(repo, 'events.jsonl'), 'utf8')).toBe('');
    }
  });

  test('hands partial runners a JSON digest of the plan', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" xmlns:lab="http://example.org/lab" id="D" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="C">
    <bpmn:extensionElements><studyflow:study runtime="local" seed="7"><studyflow:dependencies>pandas>=2.0</studyflow:dependencies><studyflow:dependencies>joblib</studyflow:dependencies></studyflow:study></bpmn:extensionElements>
    <bpmn:participant id="Pool" name="Lab" processRef="P"><bpmn:extensionElements><lab:actor kind="robot"/></bpmn:extensionElements></bpmn:participant>
    <bpmn:participant id="Screen" name="Screen"/>
    <bpmn:messageFlow id="M1" sourceRef="T" targetRef="Screen" messageRef="Trial"/>
  </bpmn:collaboration>
  <bpmn:message id="Trial" itemRef="Trial_Item"/>
  <bpmn:itemDefinition id="Trial_Item" structureRef="cognitive:Trial"/>
  <bpmn:process id="P">
    <bpmn:startEvent id="Start"><bpmn:outgoing>F1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="T" name="fit" implementation="python://m.f" studyflow:additionalArguments="k: 1">
      <bpmn:extensionElements><lab:rig platform="x"><lab:note>a</lab:note><lab:note>b</lab:note></lab:rig></bpmn:extensionElements>
      <bpmn:incoming>F1</bpmn:incoming><bpmn:outgoing>F2</bpmn:outgoing>
      <bpmn:ioSpecification><bpmn:dataInput id="In1" name="table"/></bpmn:ioSpecification>
      <bpmn:dataInputAssociation id="DIA"><bpmn:sourceRef>Dat</bpmn:sourceRef><bpmn:targetRef>In1</bpmn:targetRef><bpmn:transformation language="feel">y</bpmn:transformation></bpmn:dataInputAssociation>
      <bpmn:dataOutputAssociation id="DOA"><bpmn:targetRef>Out</bpmn:targetRef></bpmn:dataOutputAssociation>
    </bpmn:task>
    <bpmn:dataObjectReference id="Dat" name="digits" studyflow:uri="digits.csv"/>
    <bpmn:dataObjectReference id="Out" name="model"/>
    <bpmn:dataObjectReference id="Twin" name="model"/>
    <bpmn:dataObjectReference id="Shadow" name="Done"/>
    <bpmn:endEvent id="Done"><bpmn:incoming>F2</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="F1" sourceRef="Start" targetRef="T"/>
    <bpmn:sequenceFlow id="F2" sourceRef="T" targetRef="Done"/>
  </bpmn:process>
</bpmn:definitions>`;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-handoff-'));
    fs.writeFileSync(path.join(dir, 'plan.bpmn'), xml);
    // A runner that claims T and completes it, keeping a copy of what it was handed and saying what it ran with.
    writeRunner(path.join(dir, 'fake.py'), "{'elements': ['T'], 'live': False}", [
      "json.dump(step.plan, open(step.cache / 'plan.json.seen', 'w'))",
      "step.note(version='m 1.0')",
      'return 1',
    ]);
    execFileSync(process.execPath, [BIN, 'run', 'plan.bpmn', '--repo', 'run', '--quiet', '--debug',
      '--runner', `fake=python3 ${path.join(dir, 'fake.py')}`, '--option', 'sim', '--option', 'speed=2'],
    { cwd: dir, stdio: 'pipe', env: ENV });

    const digest = JSON.parse(fs.readFileSync(path.join(dir, 'run', '.cache', 'plan.json.seen'), 'utf8'));
    // The contract's version, and the run's options for the runners that know them: no flag every runner must take.
    expect(digest.protocol).toBe(3);
    expect(digest.options).toEqual({ sim: true, speed: '2' });
    expect(digest.study).toEqual({ id: 'C', name: 'Lab', seed: '7', dependencies: ['pandas>=2.0', 'joblib'] });
    expect(digest.sources.length).toBeGreaterThan(0);
    const task = digest.elements.T;
    expect(task.type).toBe('task');
    expect(task.attributes.implementation).toBe('python://m.f');
    // An extension no loaded schema declares is handed on as the XML says it.
    expect(task.extensions).toEqual([{ namespace: 'http://example.org/lab', type: 'rig', attributes: { platform: 'x', note: ['a', 'b'] } }]);
    expect(task.additionalArguments).toBe('k: 1');
    expect(task.ioSlots).toEqual({ In1: 'table' });
    expect(task.inputs).toEqual([{ source: 'Dat', target: 'In1', transformation: 'y', language: 'feel' }]);
    expect(task.outputs).toEqual([{ target: 'Out', transformation: null, language: null }]);
    expect(digest.elements.Dat.attributes.uri).toBe('digits.csv');
    expect(digest.elements.Pool.extensions[0]).toEqual({ namespace: 'http://example.org/lab', type: 'actor', attributes: { kind: 'robot' } });
    // A message flow names its message, and the message and its item definition ride along, so a runner can follow the chain.
    expect(digest.elements.M1.attributes).toEqual({ sourceRef: 'T', targetRef: 'Screen', messageRef: 'Trial' });
    expect(digest.elements.Trial).toMatchObject({ type: 'message', attributes: { itemRef: 'Trial_Item' } });
    expect(digest.elements.Trial_Item).toMatchObject({ type: 'itemDefinition', attributes: { structureRef: 'cognitive:Trial' } });
    // `names` binds a name to one element: `model` names two, and `Done` is another element's id, so neither is offered.
    expect(digest.names).toEqual({ T: 'fit', Dat: 'digits' });
    // The step's record takes what the runner ran with, which is no value a later step reads.
    const record = fs.readFileSync(path.join(dir, 'run', 'events.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(record.find((event) => event.event === 'executed' && event.id === 'T').entry).toMatchObject({ version: 'm 1.0' });
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'run', '.cache', 'Done.state.json'), 'utf8'))).not.toHaveProperty('record');
  });

  test('hands a runner the element\'s attributes with their placeholders resolved, and the plan keeps them as written', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" id="D" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="P">
    <bpmn:extensionElements><studyflow:study runtime="local"/></bpmn:extensionElements>
    <bpmn:startEvent id="Start"><bpmn:outgoing>F1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="A" name="count"><bpmn:incoming>F1</bpmn:incoming><bpmn:outgoing>F2</bpmn:outgoing></bpmn:task>
    <bpmn:task id="B" implementation="{A}"><bpmn:incoming>F2</bpmn:incoming><bpmn:outgoing>F3</bpmn:outgoing></bpmn:task>
    <bpmn:task id="C" implementation="echo://{count}/{missing}"><bpmn:incoming>F3</bpmn:incoming><bpmn:outgoing>F4</bpmn:outgoing></bpmn:task>
    <bpmn:endEvent id="Done"><bpmn:incoming>F4</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="F1" sourceRef="Start" targetRef="A"/>
    <bpmn:sequenceFlow id="F2" sourceRef="A" targetRef="B"/>
    <bpmn:sequenceFlow id="F3" sourceRef="B" targetRef="C"/>
    <bpmn:sequenceFlow id="F4" sourceRef="C" targetRef="Done"/>
  </bpmn:process>
</bpmn:definitions>`;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-attributes-'));
    fs.writeFileSync(path.join(dir, 'plan.bpmn'), xml);
    writeRunner(path.join(dir, 'fake.py'), "['A', 'B', 'C']", [
      "if step.id == 'A': return 3",
      "json.dump({'resolved': step.attributes, 'written': step.element['attributes']}, open(step.run_dir / f'{step.id}.json', 'w'))",
    ]);
    execFileSync(process.execPath, [BIN, 'run', 'plan.bpmn', '--repo', 'run', '--quiet', '--runner', `fake=python3 ${path.join(dir, 'fake.py')}`],
      { cwd: dir, stdio: 'pipe', env: ENV });

    const seen = (id: string) => JSON.parse(fs.readFileSync(path.join(dir, 'run', `${id}.json`), 'utf8'));
    // A placeholder alone is what it cites, as held; in a longer text it is filled in, and one that cites nothing stays.
    expect(seen('B')).toEqual({ resolved: { implementation: 3 }, written: { implementation: '{A}' } });
    expect(seen('C')).toEqual({ resolved: { implementation: 'echo://3/{missing}' }, written: { implementation: 'echo://{count}/{missing}' } });
  });

  test('carries a runner\'s messages while it runs, and records them', async () => {
    // BPMN draws a message flow to a step inside a sub-process only to the collapsed sub-process, so the task inside
    // talks along the cohort's flow. The walk and the digest see through its lane set, which BPMN allows there too.
    const xml = await xmlOf(`id: nested
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
C:
  type: Collaboration
  participants:
    Screen: { name: Screen, processRef: S }
    Model: { name: Model }
  messageFlows:
    M_Trial: { sourceRef: Subject, targetRef: Model }
    M_Answer: { sourceRef: Model, targetRef: Subject }
S:
  type: Process
  flowElements:
    S0: { type: StartEvent }
    Subject:
      type: SubProcess
      dataOutputAssociations:
        Out_Trials: { targetRef: Trials }
      laneSets:
        LaneSet_Subject:
          lanes:
            Lane_Screen: { name: Screen, flowNodeRef: [Play] }
      flowElements:
        E0: { type: StartEvent }
        Play: { type: Task }
        E9: { type: EndEvent }
        EF0: E0 -> Play
        EF1: Play -> E9
    Trials:
      type: DataObjectReference
      uri: trials.jsonl
    Done: { type: EndEvent }
    SF1: S0 -> Subject
    SF2: Subject -> Done
`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-nested-talk-'));
    fs.writeFileSync(path.join(dir, 'plan.bpmn'), xml);
    const heard = path.join(dir, 'heard.json');
    writeRunner(path.join(dir, 'task.py'), "['Play']", [
      "answer = step.ask('M_Trial', {'n': 1}, id='t1', timeout=30)",
      `open(${JSON.stringify(heard)}, 'w').write(json.dumps([answer]))`,
      "open(step.run_dir / 'trials.jsonl', 'w').write('{}')",
      'return 1',
    ]);
    writeRunner(path.join(dir, 'model.py'), "['Model']", [`return f"saw {step.message['content']['n']}"`]);
    execFileSync(process.execPath, [BIN, 'run', 'plan.bpmn', '--repo', 'run', '--quiet',
      '--runner', `task=python3 ${path.join(dir, 'task.py')}`, '--runner', `model=python3 ${path.join(dir, 'model.py')}`],
    { cwd: dir, stdio: 'pipe', env: ENV });

    // The trial left along the sub-process's flow, and the model's answer came back into the task that sent it.
    expect(JSON.parse(fs.readFileSync(heard, 'utf8'))).toMatchObject([{ flow: 'M_Answer', content: 'saw 1', inReplyTo: 't1' }]);
    expect(archivedState(path.join(dir, 'run', 'plan.bpmn'))._meta.reached).toMatchObject({ Play: 1, Done: 1 });
    // The dataset the steps inside filled is the sub-process's own data edge, so the sub-process generated it.
    expect(fs.readFileSync(path.join(dir, 'run', 'studyflow.log'), 'utf8')).toMatch(/save trials\.jsonl/);
    // The record holds the run as its events: each message sent with its content, each step as it ran.
    const record = fs.readFileSync(path.join(dir, 'run', 'events.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(record.find((event) => event.event === 'sent').message).toMatchObject({ id: 't1', flow: 'M_Trial', content: { n: 1 } });
    expect(record.some((event) => event.event === 'executed' && event.id === 'Play')).toBe(true);
  });

  test('hands a pool that remembers the conversation each message belongs to', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-memory-'));
    fs.writeFileSync(path.join(dir, 'plan.studyflow.yaml'), `id: memory
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
C:
  type: Collaboration
  participants:
    Subjects: { name: Subjects, participantMultiplicity: { maximum: 2 }, processRef: S }
    Model: { type: studyflow:Actor, name: Model, actorType: llm, memory: conversation }
  messageFlows:
    M_Ask: { sourceRef: Ask, targetRef: Model }
S:
  type: Process
  flowElements:
    S0: { type: StartEvent }
    Ask: { type: SendTask }
    S9: { type: EndEvent }
    SF1: S0 -> Ask
    SF2: Ask -> S9
`);
    const heard = path.join(dir, 'heard.jsonl');
    writeRunner(path.join(dir, 'model.py'), "['Model']", [`open(${JSON.stringify(heard)}, 'a').write(json.dumps(step.conversation) + '\\n')`, "return 'ok'"]);
    execFileSync(process.execPath, [BIN, 'run', 'plan.studyflow.yaml', '--repo', 'run', '--quiet', '--runner', `model=python3 ${path.join(dir, 'model.py')}`],
      { cwd: dir, stdio: 'pipe', env: ENV });
    expect(fs.readFileSync(heard, 'utf8').trim().split('\n').map((line) => JSON.parse(line)))
      .toEqual([{ id: 'Model with Subjects #1', turn: 0 }, { id: 'Model with Subjects #2', turn: 0 }]);
  });

  test('records a staged input under the hand-off that reads it, not one running beside it', async () => {
    // Two pools at once: Load cites the input by name and its runner stages it; Wait reads nothing and outlasts Load.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" id="D" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="A">
    <bpmn:startEvent id="A0"><bpmn:outgoing>AF1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="Wait"><bpmn:incoming>AF1</bpmn:incoming><bpmn:outgoing>AF2</bpmn:outgoing></bpmn:task>
    <bpmn:endEvent id="A9"><bpmn:incoming>AF2</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="AF1" sourceRef="A0" targetRef="Wait"/>
    <bpmn:sequenceFlow id="AF2" sourceRef="Wait" targetRef="A9"/>
  </bpmn:process>
  <bpmn:process id="B">
    <bpmn:startEvent id="B0"><bpmn:outgoing>BF1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="Load" studyflow:additionalArguments="data: &quot;{inputs}&quot;"><bpmn:incoming>BF1</bpmn:incoming><bpmn:outgoing>BF2</bpmn:outgoing>
    </bpmn:task>
    <bpmn:dataObjectReference id="X" name="inputs" studyflow:uri="x.json"/>
    <bpmn:endEvent id="B9"><bpmn:incoming>BF2</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="BF1" sourceRef="B0" targetRef="Load"/>
    <bpmn:sequenceFlow id="BF2" sourceRef="Load" targetRef="B9"/>
  </bpmn:process>
</bpmn:definitions>`;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-staged-'));
    fs.writeFileSync(path.join(dir, 'plan.bpmn'), xml);
    fs.writeFileSync(path.join(dir, 'x.json'), '[]');
    // A runner that stages x.json from the plan's first source while running Load, and only waits while running Wait.
    writeRunner(path.join(dir, 'fake.py'), "['Wait', 'Load']", [
      "print('pid', os.getpid())",
      "time.sleep(0.2 if step.id == 'Load' else 0.8)",
      "if step.id == 'Load': shutil.copyfile(os.path.join(step.plan['sources'][0], 'x.json'), step.run_dir / 'x.json')",
      'return step.id',
    ]);
    execFileSync(process.execPath, [BIN, 'run', 'plan.bpmn', '--repo', 'run', '--quiet',
      '--runner', `fake=python3 ${path.join(dir, 'fake.py')}`], { cwd: dir, stdio: 'pipe', env: ENV });

    const log = fs.readFileSync(path.join(dir, 'run', 'studyflow.log'), 'utf8');
    expect(log.match(/stage x\.json/g)).toHaveLength(1);
    // One process ran both, each hand-off on its own; what it printed is in the run log.
    const pids = [...log.matchAll(/runner\.stdout\s+pid (\d+)/g)].map((line) => line[1]);
    expect(pids).toHaveLength(2);
    expect(pids[0]).toBe(pids[1]);
  });

  test('a re-run appends to a data store what the run it redoes appended, once', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-store-'));
    fs.writeFileSync(path.join(dir, 'plan.studyflow.yaml'), `id: store
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
C:
  type: Collaboration
  participants:
    Subject: { name: Each subject, participantMultiplicity: { maximum: 2 }, processRef: P }
P:
  type: Process
  flowElements:
    Start: { type: StartEvent }
    Record:
      type: Task
      dataOutputAssociations: { Out_Log: { targetRef: Log } }
    Log: { type: DataStoreReference, uri: log.jsonl }
    Done: { type: EndEvent }
    F1: Start -> Record
    F2: Record -> Done
`);
    writeRunner(path.join(dir, 'fake.py'), "['Record']", ["open(step.run_dir / 'log.jsonl', 'a').write(json.dumps(step.values['state']['_meta']['instance']) + '\\n')"]);
    const run = (file: string) => execFileSync(process.execPath, [BIN, 'run', file, '--repo', path.join(dir, 'run'), '--quiet', '--runner', `fake=python3 ${path.join(dir, 'fake.py')}`],
      { cwd: dir, stdio: 'pipe', env: ENV });
    run('plan.studyflow.yaml');
    const first = fs.readFileSync(path.join(dir, 'run', 'log.jsonl'), 'utf8');
    expect(first.trim().split('\n')).toHaveLength(2);
    run(path.join(dir, 'run', 'plan.studyflow.yaml'));
    expect(fs.readFileSync(path.join(dir, 'run', 'log.jsonl'), 'utf8')).toBe(first);
  });

  test('keeps what a runner had written before its step failed', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-partial-'));
    fs.writeFileSync(path.join(dir, 'plan.studyflow.yaml'), 'id: partial\ndefinitions:\n  targetNamespace: http://bpmn.io/schema/bpmn\nP:\n  type: Process\n  flowElements:\n    Start: { type: StartEvent }\n    Work: { type: Task }\n    Done: { type: EndEvent }\n    F1: Start -> Work\n    F2: Work -> Done\n');
    writeRunner(path.join(dir, 'fake.py'), "['Work']", ["step.write('P', 'kept', 3)", "raise RuntimeError('boom')"]);
    expect(() => execFileSync(process.execPath, [BIN, 'run', 'plan.studyflow.yaml', '--repo', 'run', '--quiet', '--runner', `fake=python3 ${path.join(dir, 'fake.py')}`],
      { cwd: dir, stdio: 'pipe', env: ENV })).toThrow();
    expect(fs.readFileSync(path.join(dir, 'run', 'studyflow.log'), 'utf8')).toMatch(/RuntimeError: boom/);
    expect((yaml.load(fs.readFileSync(path.join(dir, 'run', 'plan.studyflow.yaml'), 'utf8')) as any).state.P.kept).toBe(3);
  });

  test('restores an output the worktree lost from the commit that made it, rather than redoing the step', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:studyflow="https://w3id.org/studyflow/core" id="D" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="P">
    <bpmn:startEvent id="S"><bpmn:outgoing>F1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="Make"><bpmn:incoming>F1</bpmn:incoming><bpmn:outgoing>F2</bpmn:outgoing>
      <bpmn:dataOutputAssociation id="Out_Y"><bpmn:targetRef>Y</bpmn:targetRef></bpmn:dataOutputAssociation>
    </bpmn:task>
    <bpmn:dataObjectReference id="Y" name="result" studyflow:uri="out.json"/>
    <bpmn:endEvent id="E"><bpmn:incoming>F2</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="Make"/>
    <bpmn:sequenceFlow id="F2" sourceRef="Make" targetRef="E"/>
  </bpmn:process>
</bpmn:definitions>`;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-restore-'));
    fs.writeFileSync(path.join(dir, 'p.bpmn'), xml);
    // A replayable runner (`live: false`), so the second run may skip what the first one made.
    writeRunner(path.join(dir, 'fake.py'), "{'elements': ['Make'], 'live': False}", [
      "open(step.run_dir / 'out.json', 'w').write('{\"made\": 1}')",
      'return step.id',
    ]);
    const run = (plan: string, ...args: string[]) => execFileSync(process.execPath, [BIN, 'run', plan, '--quiet',
      '--runner', `fake=python3 ${path.join(dir, 'fake.py')}`, ...args], {
      cwd: dir, stdio: 'pipe', env: ENV,
    });
    run(path.join(dir, 'p.bpmn'), '--repo', 'run');
    const made = path.join(dir, 'run', 'out.json');
    fs.rmSync(made);
    run(path.join(dir, 'run', 'p.bpmn'));

    const log = fs.readFileSync(path.join(dir, 'run', 'studyflow.log'), 'utf8');
    expect(fs.readFileSync(made, 'utf8')).toBe('{"made": 1}');
    expect(log).toContain('restore out.json');
    expect(log).toContain('↻ Make');  // restored, not redone
  });

});

test.describe('a run that keeps its data out of the history', () => {
  test.skip(!hasPython(), 'python3 is not on PATH');

  test('commits the study and the digests of the rest, which validate, prov and a re-run read in the run directory; a re-run missing one stops', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-outside-'));
    fs.writeFileSync(path.join(dir, 'p.studyflow.yaml'), `id: outside
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
P:
  type: Process
  flowElements:
    Start: { type: StartEvent }
    Make:
      type: Task
      dataOutputAssociations: { Out_Y: { targetRef: Y } }
    Y: { type: DataObjectReference, uri: out.json }
    Done: { type: EndEvent }
    F1: Start -> Make
    F2: Make -> Done
`);
    // A replayable runner that writes its output, and a picture under a name no data element gives.
    writeRunner(path.join(dir, 'fake.py'), "{'elements': ['Make'], 'live': False}", [
      "(step.run_dir / 'frames').mkdir(exist_ok=True)",
      "open(step.run_dir / 'frames' / '1.jpg', 'w').write('face')",
      "open(step.run_dir / 'out.json', 'w').write('{\"made\": 1}')",
      'return 1',
    ]);
    const repo = path.join(dir, 'run');
    const archived = path.join(repo, 'p.studyflow.yaml');
    const studyflow = (...args: string[]) => spawnSync(process.execPath, [BIN, ...args], { cwd: dir, env: ENV, encoding: 'utf8' });
    const run = (file: string, ...extra: string[]) => studyflow('run', file, '--repo', repo, '--quiet', '--runner', `fake=python3 ${path.join(dir, 'fake.py')}`, ...extra);
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
    // Every file any commit ever held, `.gitattributes` aside (there where git-lfs is installed).
    const committed = () => [...new Set(git('log', '--all', '--format=', '--name-only').split('\n').filter((name) => name && name !== '.gitattributes'))].sort();
    const sha = (file: string) => createHash('sha256').update(fs.readFileSync(path.join(repo, file))).digest('hex');

    expect(run('p.studyflow.yaml', '--data-outside-history').status).toBe(0);
    expect(committed()).toEqual(['.gitignore', 'data.sha256', 'p.studyflow.yaml']);
    // The last commit's manifest lists every other file, the record and the log included, by the SHA-256 of the file kept.
    const manifest = git('show', 'HEAD:data.sha256').split('\n').map((line) => line.split('  ').reverse());
    expect(manifest.map(([name]) => name)).toEqual(['events.jsonl', 'frames/1.jpg', 'out.json', 'studyflow.log']);
    for (const [name, digest] of manifest) expect(digest).toBe(sha(name));
    // The executed copy is checked against its record beside it, and prov reads that record there.
    expect(studyflow('validate', archived).stdout).toContain(': OK');
    expect(studyflow('prov', repo).stdout).toContain('prov:Activity');

    // A re-run keeps it out unasked, and reuses the step whose output is as its commit's manifest has it.
    expect(run(archived).status).toBe(0);
    expect(fs.readFileSync(path.join(repo, 'studyflow.log'), 'utf8')).toContain('↻ Make');
    expect(committed()).toEqual(['.gitignore', 'data.sha256', 'p.studyflow.yaml']);
    // An output the run directory lost cannot come back from the history, so the re-run stops rather than make another.
    fs.rmSync(path.join(repo, 'out.json'));
    expect(run(archived).status).toBe(1);
    expect(fs.readFileSync(path.join(repo, 'studyflow.log'), 'utf8')).toMatch(/out\.json is not as \w{8} left it, and this run repository keeps its data out of its history/);
    expect(fs.existsSync(path.join(repo, 'out.json'))).toBe(false);

    // A clone holds no record: prov says where it is.
    execFileSync('git', ['clone', '-q', repo, path.join(dir, 'clone')], { stdio: 'pipe' });
    expect(studyflow('prov', path.join(dir, 'clone')).stderr).toContain("was kept out of its run repository's history (data.sha256 holds its SHA-256)");
  });
});

/** The shapes of the crate and the log are pinned in rocrate.unit.spec.ts and ocel.unit.spec.ts. */
test.describe('a run\'s record in other standards', () => {
  test.skip(!hasPython(), 'python3 is not on PATH');

  test('crate copies the study, the record, the log and what the steps made beside their metadata; ocel gives each participant its own events', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-exports-'));
    fs.writeFileSync(path.join(dir, 'p.studyflow.yaml'), `id: exports
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
C:
  type: Collaboration
  participants:
    Subjects:
      name: Subjects
      participantMultiplicity:
        maximum: 2
      processRef: P
P:
  type: Process
  flowElements:
    Start: { type: StartEvent }
    Make:
      type: Task
      name: Make the table
      dataOutputAssociations: { Out_Y: { targetRef: Y } }
    Y: { type: DataObjectReference, uri: data/out.json }
    Done: { type: EndEvent }
    F1: Start -> Make
    F2: Make -> Done
`);
    writeRunner(path.join(dir, 'fake.py'), "{'elements': ['Make'], 'live': False}", [
      "(step.run_dir / 'data').mkdir(exist_ok=True)",
      "open(step.run_dir / 'data' / 'out.json', 'w').write('{\"made\": 1}')",
      'return 1',
    ]);
    const repo = path.join(dir, 'run');
    const studyflow = (...args: string[]) => spawnSync(process.execPath, [BIN, ...args], { cwd: dir, env: ENV, encoding: 'utf8' });
    expect(studyflow('run', 'p.studyflow.yaml', '--repo', repo, '--quiet', '--concurrency', '2', '--runner', `fake=python3 ${path.join(dir, 'fake.py')}`).status).toBe(0);

    const crate = path.join(dir, 'crate');
    expect(studyflow('crate', repo, crate).stderr).toContain("required option '--license <license>'");
    expect(studyflow('crate', repo, crate, '--license', 'CC0-1.0').status).toBe(0);
    expect(fs.readdirSync(crate, { recursive: true }).sort()).toEqual(['data', 'data/out.json', 'events.jsonl', 'p.studyflow.yaml', 'ro-crate-metadata.json', 'studyflow.log']);
    const graph: Record<string, any>[] = JSON.parse(fs.readFileSync(path.join(crate, 'ro-crate-metadata.json'), 'utf8'))['@graph'];
    expect(graph.find((entity) => entity['@type'] === 'CreateAction')).toMatchObject({ instrument: { '@id': 'p.studyflow.yaml' }, result: [{ '@id': 'data/out.json' }] });
    expect(graph.find((entity) => entity['@id'] === 'data/out.json')!.sha256).toBe(createHash('sha256').update('{"made": 1}').digest('hex'));
    // The study as run names the run as well as its repository does, and a folder with files in it is left alone.
    expect(studyflow('crate', path.join(repo, 'p.studyflow.yaml'), path.join(dir, 'again'), '--license', 'CC0-1.0').status).toBe(0);
    expect(studyflow('crate', repo, crate, '--license', 'CC0-1.0').stderr).toContain('holds files already');

    // The two participants walked at once, and each still has its own events.
    const log = JSON.parse(studyflow('ocel', repo).stdout) as { events: { type: string; relationships: { objectId: string; qualifier: string }[] }[] };
    const traces: Record<string, string[]> = {};
    for (const { type, relationships } of log.events) {
      const participant = relationships.find(({ qualifier }) => qualifier === 'participant')?.objectId.split('/participant/')[1];
      if (participant) (traces[participant] ??= []).push(type);
    }
    expect(traces).toEqual({ 'Subjects#1': ['Start', 'Make the table', 'Done'], 'Subjects#2': ['Start', 'Make the table', 'Done'] });
  });
});

test.describe('studyflow run on a converted study', () => {
  test.skip(!hasUv(), 'uv is not on PATH');

  test('stages a boundary input from beside the YAML file, run from another folder, and keeps the study as YAML', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-inputs-'));
    fs.mkdirSync(path.join(dir, 'study'));
    fs.mkdirSync(path.join(dir, 'elsewhere'));
    fs.writeFileSync(path.join(dir, 'study', 'counts.json'), '[1, 2, 3]');
    fs.writeFileSync(path.join(dir, 'study', 'dump.studyflow.yaml'), `id: inputs
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
S:
  type: Process
  flowElements:
    Start:
      type: StartEvent
    Dump:
      type: ServiceTask
      implementation: python://json.dumps
      dataInputAssociations:
        In:
          sourceRef:
            - counts
          transformation: obj
    counts:
      type: DataObjectReference
      uri: counts.json
    Done:
      type: EndEvent
    F1: Start -> Dump
    F2: Dump -> Done
`);
    // The python plugin's runner, which stages `counts.json`, is named.
    const studyflow = (...args: string[]) => execFileSync(process.execPath, [BIN, 'run', ...args, '--quiet'], {
      cwd: path.join(dir, 'elsewhere'),
      stdio: 'pipe',
      env: { ...ENV, STUDYFLOW_PYTHON_PY: PYTHON },
    });
    studyflow(path.join(dir, 'study', 'dump.studyflow.yaml'), '--repo', path.join(dir, 'run'));
    expect(fs.readFileSync(path.join(dir, 'run', 'counts.json'), 'utf8')).toBe('[1, 2, 3]');
    // The run repository keeps the study as it came, YAML under the original's name, with the input the python
    // runner staged recorded on it.
    const kept = path.join(dir, 'run', 'dump.studyflow.yaml');
    const counts = (yaml.load(fs.readFileSync(kept, 'utf8')) as any).S.flowElements.counts;
    expect(counts.type).toBe('DataObjectReference');
    expect(counts.extensions['prov:Activity']).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'imported' })]));
    // Run again from there, the study runs on in that repository.
    studyflow(kept);
    const log = execFileSync('git', ['-C', path.join(dir, 'run'), 'log', '--format=%s'], { encoding: 'utf8' });
    expect(log).toMatch(/^finished[\s\S]*^finished/m);
    // Nothing changed, so the step is reused: the YAML the commit in its record holds is read back, and draws the
    // element it compares the same.
    expect(log).toContain('skipped Dump (run run)');
  });
});
