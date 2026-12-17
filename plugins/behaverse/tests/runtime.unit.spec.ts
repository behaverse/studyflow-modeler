import { expect, test } from '@playwright/test';

import { Study } from '@canvas/index.ts';
import { checkComposed } from '@core/checks/values';
import { planOf } from '@core/engine/plan';
import { attributeOverridesIn } from '@core/model/parameters';
import { parseStudyflow } from '@runner/studyflow';
import { freshMetamodel, studyModel } from '@tests/schemas';

const UNITY = 'behaverse://assessment-unity';
const GODOT = 'behaverse://assessment-godot';

/** One task holding `attributes`, with `wired` as the Parameters wired into it. */
const study = (attributes: Record<string, string>, wired?: Record<string, string>): string => `id: runtimes
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
S:
  type: Process
  flowElements:
    Play:
      type: ChoreographyTask
      extensionElements:
        - ${JSON.stringify({ type: 'behaverse:Task', instrument: 'NB', ...attributes })}
${wired ? `      dataInputAssociations:
        In_Wired:
          sourceRef:
            - Wired
    Wired:
      type: DataObjectReference
      extensionElements:
        - type: studyflow:Parameters
          values: ${JSON.stringify(wired)}
` : ''}`;

const THREE = ['runtime', 'release', 'implementation'] as const;

/** Those of `Play` as a runner is handed them. */
const planned = (text: string): unknown[] => {
  const { attributes } = planOf(studyModel(text)).elements.Play.extensions[0];
  return THREE.map((name) => attributes[name]);
};

test('a task\'s runtime and release spell its implementation and are read off it, and a runner is handed the implementation alone', () => {
  const CASES: [label: string, held: Record<string, string>, runtime: string | undefined, release: string | undefined, implementation: string | undefined][] = [
    ['none, which plays on Unity', {}, 'unity', undefined, undefined],
    ['a runtime', { runtime: 'godot' }, 'godot', undefined, GODOT],
    ['a release, of the runtime it has unsaid', { release: '26.10.1' }, 'unity', '26.10.1', `${UNITY}@26.10.1`],
    ['a build', { implementation: GODOT }, 'godot', undefined, GODOT],
    ['a release of a build', { implementation: `${UNITY}@26.10.1` }, 'unity', '26.10.1', `${UNITY}@26.10.1`],
    ['all, agreeing', { runtime: 'unity', release: '26.10.1', implementation: `${UNITY}@26.10.1` }, 'unity', '26.10.1', `${UNITY}@26.10.1`],
    ['another plugin\'s task', { implementation: 'jspsych://n-back@8' }, undefined, undefined, 'jspsych://n-back@8'],
    ['a build neither says', { implementation: `${UNITY}#frame` }, undefined, undefined, `${UNITY}#frame`],
    ['a runtime the run fills in', { runtime: '{engine}' }, '{engine}', undefined, 'behaverse://assessment-{engine}'],
  ];
  for (const [label, held, ...read] of CASES) {
    const model = studyModel(study(held));
    expect(THREE.map((name) => model.attributeOrDefault(model.get('Play')!, name)), label).toEqual(read);
    expect(planned(study(held)), `${label}: the plan`).toEqual([undefined, undefined, read[2]]);
    expect(checkComposed(model), label).toEqual([]);
  }
});

test('a runtime or a release its implementation does not say is an error, in the file or in the Parameters wired in', () => {
  const FILES: [Record<string, string>, string][] = [
    [{ runtime: 'godot', implementation: UNITY }, `"Play" has runtime: "godot", but its implementation is "${UNITY}": keep one of them`],
    [{ release: '26.10.1', implementation: UNITY }, `"Play" has release: "26.10.1", but its implementation is "${UNITY}": keep one of them`],
  ];
  for (const [held, message] of FILES) expect(checkComposed(studyModel(study(held)))).toEqual([{ severity: 'error', elementId: 'Play', message }]);
  expect(() => planned(study({}, { runtime: 'godot', implementation: UNITY }))).toThrow(/Play reads runtime godot, which its implementation .* does not say/);
  expect(() => planned(study({ implementation: 'jspsych://n-back@8' }, { release: '26.10.1' }))).toThrow(/Play reads release 26.10.1, which its implementation .* has no place for/);
});

test('what is wired is what a run uses, over what the task holds, in the plan and on the page, and the inspector shows it', async () => {
  const CASES: [held: Record<string, string>, wired: Record<string, string>, shown: (string | undefined)[]][] = [
    [{ implementation: `${UNITY}@26.10.1` }, { runtime: 'godot' }, ['godot', '', GODOT]],
    [{ implementation: `${UNITY}@26.10.1` }, { release: '26.11.0' }, [undefined, '26.11.0', `${UNITY}@26.11.0`]],
    [{ runtime: 'unity' }, { release: '26.12.0', runtime: 'godot' }, ['godot', '26.12.0', `${GODOT}@26.12.0`]],
    [{ runtime: 'unity' }, { implementation: `${GODOT}@26.12.0` }, ['godot', '26.12.0', `${GODOT}@26.12.0`]],
  ];
  for (const [held, wired, shown] of CASES) {
    const label = JSON.stringify([held, wired]);
    expect(planned(study(held, wired)), label).toEqual([undefined, undefined, shown[2]]);
    const model = studyModel(study(held, wired));
    const overrides = attributeOverridesIn(model, model.get('Play')!);
    expect(THREE.map((name) => overrides.get(name)?.value), label).toEqual(shown);

    const xml = await (await Study.open(study(held, wired), { metamodel: freshMetamodel() })).toXml();
    const page = (await parseStudyflow(xml, freshMetamodel())).model;
    expect(page.attributeOrDefault(page.get('Play')!, 'implementation'), label).toBe(shown[2]);
    expect(checkComposed(page), label).toEqual([]);
  }
});

test('an edit of any of the three keeps the implementation alone; another runtime drops the release, and one it cannot say is refused', async () => {
  const CASES: [label: string, held: Record<string, string>, attribute: string, value: string | null, kept: string | undefined][] = [
    ['a runtime picked', {}, 'runtime', 'godot', GODOT],
    ['another runtime picked', { implementation: `${UNITY}@26.10.1` }, 'runtime', 'godot', GODOT],
    ['the same runtime picked', { implementation: `${UNITY}@26.10.1` }, 'runtime', 'unity', `${UNITY}@26.10.1`],
    ['the runtime cleared', { implementation: UNITY }, 'runtime', null, undefined],
    ['a release typed on a task naming no build', {}, 'release', '26.10.1', `${UNITY}@26.10.1`],
    ['a release typed beside the runtime a file holds', { runtime: 'godot' }, 'release', '26.12.0', `${GODOT}@26.12.0`],
    ['the release cleared', { implementation: `${UNITY}@26.10.1` }, 'release', '', UNITY],
    ['an implementation over the runtime a file holds', { runtime: 'godot' }, 'implementation', 'jspsych://n-back@8', 'jspsych://n-back@8'],
    ['the implementation cleared where a file holds a runtime', { runtime: 'godot' }, 'implementation', null, undefined],
    ['no runtime, on another plugin\'s task', { implementation: 'jspsych://n-back@8' }, 'runtime', null, 'jspsych://n-back@8'],
  ];
  for (const [label, held, attribute, value, kept] of CASES) {
    const opened = await Study.open(study(held), { metamodel: freshMetamodel() });
    expect(opened.set({ id: 'Play', attribute, value }).ok, label).toBe(true);
    expect(THREE.map((name) => opened.model.attribute(opened.model.get('Play')!, name)), label).toEqual([undefined, undefined, kept]);
  }
  for (const [held, attribute, value] of [[{}, 'runtime', 'unreal'], [{}, 'release', 'two words'], [{ implementation: 'jspsych://n-back@8' }, 'release', '26.10.1']] as const) {
    const opened = await Study.open(study(held), { metamodel: freshMetamodel() });
    expect(opened.set({ id: 'Play', attribute, value }), value).toMatchObject({ ok: false, reason: expect.stringContaining('behaverse://assessment-{runtime}{@release}') });
  }
});

test('a new task names no build of its own, so one it is given stands', async () => {
  for (const implementation of [undefined, GODOT]) {
    const opened = await Study.open(study({}), { metamodel: freshMetamodel() });
    const { id } = opened.add({ type: 'behaverse:Task', ...(implementation ? { attributes: { implementation } } : {}) });
    expect(THREE.map((name) => opened.model.attribute(opened.model.get(id!)!, name))).toEqual([undefined, undefined, implementation]);
  }
});
