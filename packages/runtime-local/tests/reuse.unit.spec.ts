import { expect, test } from '@playwright/test';

import { MACHINE, Walk, planOf, recordOf, type Handback, type RunEvent } from '@core/engine';
import { Graph } from '@core/engine/graph';
import type { RunRepo } from '@runtime-local/repository';
import { Records } from '@runtime-local/reuse';
import type { ElementRecord } from '@runtime-local/stamps';
import { studyModel } from '@tests/schemas';

/** A run folder without the folder: each call runs a study with the records of the calls before it, and says what it did.
 * `+X` ran, `~X` ran again for its value in memory alone, `=X` was skipped, `!X` failed; a gateway `X>flow` decided and `X=flow` replayed.
 * A step sums its arguments, once `late` has passed, and hands on no value if `kept`. One of `answers` is a live runner's: it
 * answers so, or hands back so. */
function folder(answers: Record<string, unknown> = {}): (study: string) => Promise<string> {
  const recorded: RunEvent[] = [];
  const prior = new Map<string, ElementRecord>();
  const drawings = new Map<string, Map<string, string>>();
  const files = new Map<string, unknown>();
  const committed = new Map<string, Map<string, unknown>>();
  let time = 0;
  return async (study) => {
    const plan = planOf(studyModel(`id: study\ndefinitions:\n  targetNamespace: http://bpmn.io/schema/bpmn\n${study}`));
    const commit = `commit ${drawings.size}`;
    const drawn = new Map(Object.entries(plan.elements).map(([id, element]): [string, string] => [id, JSON.stringify(element)]));
    const now = (): string => String(time += 1);
    const events: RunEvent[] = [{ event: 'started', at: now(), run: commit, state: {}, stamp: {} }];
    const reuse: { records?: Records } = {};
    const walk = new Walk(plan, {
      ...MACHINE,
      now,
      random: () => 0.6,
      log: () => undefined,
      record: (event) => events.push(event),
      claim: (id) => (plan.elements[id].type === 'task' || id in answers ? { name: 'test', live: id in answers } : undefined),
      perform: async (id, _values, { attributes }) => {
        const [, args, how] = /^(.*?) ?(late|kept)?$/.exec(String(attributes.additionalArguments ?? ''))!;
        if (how === 'late') await new Promise((resolve) => { setTimeout(resolve, 20); });
        const result = id in answers ? answers[id] : args.split(' ').reduce((sum, arg) => sum + Number(arg), 0);
        if (Number.isNaN(result)) throw new Error(`${id} sums ${args}`);
        if (typeof result === 'object') return result as Handback;
        const targets = plan.elements[id].outputs.map(({ target }) => target!);
        for (const target of targets) files.set(plan.elements[target].attributes.uri, result);
        return how === 'kept' ? {} : { result, values: Object.fromEntries(targets.map((target) => [target, result])) };
      },
      reuse: { activity: (...asked) => reuse.records!.activity(...asked), decision: (id) => reuse.records!.decision(id) },
    });
    reuse.records = new Records({
      graph: new Graph(plan), live: walk.live, prior: new Map(prior), recorded: [...recorded], redone: [...drawings.keys()].at(-1), events, dir: '', sources: [],
      repo: {
        active: true, restore: () => false, commitForNode: () => undefined,
        changedSince: (at: string, uris: string[]) => uris.some((uri) => files.get(uri) !== committed.get(at)!.get(uri)),
      } as unknown as RunRepo,
      drawnAt: (at, id) => drawings.get(at)!.get(id) ?? null,
      drawn: (id) => drawn.get(id) ?? '',
    });
    await walk.run().catch(() => undefined);

    recorded.push(...events);
    drawings.set(commit, drawn);
    committed.set(commit, new Map(files));
    const { executed, decided } = recordOf(events);
    for (const [id, when] of executed) prior.set(id, { run: commit, when, commit });
    for (const [id, { flow, when }] of decided) prior.set(id, { run: commit, when, what: flow, commit });
    return events.flatMap((happened) => {
      if (happened.event === 'failed') return [`!${happened.id}`];
      if (happened.event === 'reused') return [happened.flow ? `${happened.id}=${happened.flow}` : `=${happened.id}`];
      if (happened.event !== 'executed' || happened.entry?.type === undefined || /Event$|SubProcess$|CallActivity$/.test(happened.entry.type)) return [];
      return [happened.flow ? `${happened.id}>${happened.flow}` : `${happened.trusted ? '~' : '+'}${happened.id}`];
    }).join(' ');
  };
}

const step = (id: string, args: string, target?: string): string => `    ${id}: { type: Task, additionalArguments: "${args}"${target ? `, dataOutputAssociations: { Out_${id}: { targetRef: ${target} } }` : ''} }\n`;
const reader = (id: string, args: string, source: string): string => `    ${id}: { type: Task, additionalArguments: "${args}", dataInputAssociations: { In_${id}: { sourceRef: ${source} } } }\n`;
const flow = (id: string, from: string, to: string, condition?: string): string => (
  `    ${id}: { type: SequenceFlow, sourceRef: ${from}, targetRef: ${to}${condition ? `, conditionExpression: "${condition}"` : ''} }\n`);
const path = (...ids: string[]): string => ids.slice(1).map((id, i) => `    ${ids[i]}_${id}: ${ids[i]} -> ${id}\n`).join('');
/** `package.json` stands for a file that is there, whatever the run says it holds. */
const object = (id: string, uri?: string): string => `    ${id}: { type: DataObjectReference, name: ${id.toLowerCase()}${uri ? `, uri: ${uri}` : ''} }\n`;
const gateway = (id: string, otherwise?: string, type = 'ExclusiveGateway'): string => `    ${id}: { type: ${type}${otherwise ? `, default: ${otherwise}` : ''} }\n`;
const catching = (id: string, from: string): string => `    ${id}: { type: BoundaryEvent, attachedToRef: ${from}, eventDefinitions: { ${id}_Error: { type: ErrorEventDefinition } } }\n`;
const inside = (id: string, elements: string): string => `    ${id}:\n      type: SubProcess\n      flowElements:\n${elements.replace(/^/gm, '    ').trimEnd()}\n`;
const process = (elements: string): string => `P:\n  type: Process\n  flowElements:\n    Start: { type: StartEvent }\n    End: { type: EndEvent }\n${elements}`;

test('a record stands only while its element finds in the state what it found then', async () => {
  const answers: Record<string, unknown> = { Ask: 1 };
  const run = folder(answers);
  // The reference has no name of its own, so the condition reads the data store by the store's.
  const study = (count: string, weigh: string, enough: string): string => `N_Store: { type: DataStore, name: n, value: 0 }
A_Store: { type: DataStore, name: a, value: 0 }
${process(`    N: { type: DataStoreReference, dataStoreRef: N_Store }
    A: { type: DataStoreReference, dataStoreRef: A_Store }
${step('Ask', '', 'A')}${step('Count', count, 'N')}${step('Weigh', weigh)}${gateway('Enough', 'Few')}${step('Show', '{n} 1')}
${path('Start', 'Ask', 'Count', 'Weigh', 'Enough')}${flow('Many', 'Enough', 'Show', `${enough} and a > 0`)}${flow('Few', 'Enough', 'End')}${path('Show', 'End')}`)}`;

  expect(await run(study('3 4', '1', 'n >= 5'))).toBe('+Ask +Count +Weigh Enough>Many +Show');
  expect(await run(study('3 4', '1', 'n >= 5')), 'a live step that answers the same').toBe('+Ask =Count =Weigh Enough=Many =Show');
  answers.Ask = 0;
  expect(await run(study('3 4', '1', 'n >= 5')), 'and one that answers otherwise').toBe('+Ask =Count =Weigh Enough>Few');
  answers.Ask = 1;
  expect(await run(study('1 1', 'fails', 'n >= 5')), 'a run that stops once n is another').toBe('+Ask +Count !Weigh');
  expect(await run(study('1 1', '1', 'n >= 5')), 'the next one, which finds nothing changed since').toBe('+Ask =Count =Weigh Enough>Few');
  expect(await run(study('1 1', '1', 'n >= 1')), 'a branch left, and taken again with another n').toBe('+Ask =Count =Weigh Enough>Many +Show');
});

test('a step whose record stands runs again only where this run needs the value that it alone holds', async () => {
  // Load holds 7 in memory alone, and Show, or another, reads it as n.
  const load = `${step('Load', '3 4', 'N')}${object('N')}`;
  const store = (value: unknown = 0): string => `S_Store: { type: DataStore, name: s, value: ${value} }\n`;
  const s = '    S: { type: DataStoreReference, dataStoreRef: S_Store }\n';
  const both = (id: string): string => gateway(id, undefined, 'ParallelGateway');

  const alternatives = (which: string, enough: string): string => process(`${gateway('Which', 'To_B')}${step('A', '3 4', 'N')}${step('B', '1', 'N')}${object('N')}${step('Weigh', '3', 'M')}${object('M')}${gateway('Enough', 'Few')}
${path('Start', 'Which')}${flow('To_A', 'Which', 'A', which)}${flow('To_B', 'Which', 'B')}${path('A', 'Weigh', 'Enough')}${path('B', 'Weigh')}${flow('Few', 'Enough', 'End')}${flow('Many', 'Enough', 'End', enough)}`);
  const past = (which: string, gate = gateway('Which', 'Past')): string => process(`${load}${gate}${step('Clean', '{n} 10', 'N')}${gateway('Merge')}${step('Show', '{n} 1')}
${path('Start', 'Load', 'Which')}${flow('Clean_It', 'Which', 'Clean', which)}${flow('Past', 'Which', 'Merge')}${path('Clean', 'Merge', 'Show', 'End')}`);
  const allocated = (ratio: string): string => past('', `    Which: { type: ExclusiveGateway, extensions: { cognitive:RandomGateway: { allocationRatio: "${ratio}" } } }\n`);
  const made = (which: string): string => process(`${gateway('Which', 'Past')}${load}${gateway('Merge')}${gateway('Enough', 'Few')}${path('Start', 'Which')}${flow('Made', 'Which', 'Load', which)}
${flow('Past', 'Which', 'Merge')}${path('Load', 'Merge', 'Enough')}${flow('Many', 'Enough', 'End', 'n >= 5')}${flow('Few', 'Enough', 'End')}`);
  const graded = (...flows: string[]): string => process(`${load}${gateway('Enough', 'Few')}${path('Start', 'Load', 'Enough')}${flows.join('')}${flow('Few', 'Enough', 'End')}`);
  const spilled = (args: string): string => store() + process(`${step('Load', '3 4 kept', 'S')}${s}${reader('Show', args, 'S')}${path('Start', 'Load', 'Show', 'End')}`);
  const between = (enough: number): string => store() + process(`${s}${step('A', '1', 'S')}${gateway('Enough', 'Few')}${step('B', '9', 'S')}${path('Start', 'A', 'Enough')}
${flow('Many', 'Enough', 'B', `s > ${enough}`)}${flow('Few', 'Enough', 'B')}${path('B', 'End')}`);
  const ended = (args: string): string => store() + process(`${load}${s}${inside('Block', `${both('Fork')}${step('Try', args)}${step('Set', '1', 'S')}${path('Fork', 'Try', 'Set')}`)}${catching('Oops', 'Block')}
${step('Show', '{n} {s}')}${path('Start', 'Load', 'Block', 'Show', 'End')}${path('Oops', 'Show')}`);
  const watched = (when: string, args: string): string => process(`${load}${step('Try', '1')}${step('Show', args)}${path('Start', 'Load', 'Try', 'End')}${path('Now', 'Show', 'End')}
    Now: { type: BoundaryEvent, attachedToRef: Try, eventDefinitions: { Now_If: { type: ConditionalEventDefinition, condition: "${when}" } } }\n`);
  const handed = process(`${load}${inside('Block', step('Show', '{n} 1'))}      dataInputAssociations: { In_N: { sourceRef: N } }
${path('Start', 'Load', 'Block', 'End')}`);
  const started = (value: unknown): string => store(value) + process(`${load}${step('Show', '{n} {s}')}${path('Start', 'Load', 'Show', 'End')}`);
  const owned = (k: number): string => process(`${load}    Show: { type: Task, properties: { Show_K: { name: k, value: "${k}" } }, additionalArguments: "{n} {k}" }\n${path('Start', 'Load', 'Show', 'End')}`);
  const saved = (ready: string): string => process(`${load}${step('Ready', ready, 'F')}${step('Save', '{n} 1', 'F')}${object('F', 'package.json')}${path('Start', 'Load', 'Ready', 'Save', 'End')}`);
  const lost = process(`${load}${step('Save', '{n} 1', 'F')}${object('F', 'lost.json')}${path('Start', 'Load', 'Save', 'End')}`);
  const wired = (k: number, beside = ''): string => process(`${load}${beside}    Knobs: { type: DataObjectReference, extensions: { studyflow:Parameters: { values: "k: ${k}" } } }
${inside('Block', step('Show', '{n} {k}'))}      dataInputAssociations: { In_K: { sourceRef: Knobs } }
${path('Start', 'Load', 'Block', 'End')}`);
  const remade = (clean = ''): string => process(`${load}${clean}${object('M')}${step('Show', '{n} 1')}${path('Start', 'Load', ...(clean ? ['Clean'] : []), 'Show', 'End')}`);
  const clean = (target: string): string => step('Clean', '{n} 10', target);
  const set = (...steps: string[]): string => store() + process(`${load}${steps.map((id) => step(id, '1', 'S') + s).join('')}${step('Show', '{n} {s}')}${path('Start', 'Load', ...steps, 'Show', 'End')}`);
  const joined = (args: string): string => process(`${load}${both('Fork')}${step('Weigh', '{n} 3', 'M')}${object('M')}${step('Rest', '1')}${both('Join')}${step('Show', args)}
${path('Start', 'Load', 'Fork', 'Weigh', 'Join', 'Show', 'End')}${path('Fork', 'Rest', 'Join')}`);
  // Of two steps skipped, the one with fewer before it comes first, though it came last when the one before it took its time.
  const raced = store() + process(`${load}${s}${both('Fork')}${step('Rest', '1 late')}${step('A', '1', 'S')}${['X', 'Y', 'Z'].map((id) => step(id, '1')).join('')}${step('B', '2', 'S')}${both('Join')}${step('Show', '{n} {s}')}
${path('Start', 'Load', 'Fork', 'Rest', 'A', 'Join', 'Show', 'End')}${path('Fork', 'X', 'Y', 'Z', 'B', 'Join')}`);
  const calling = (args: string): string => `${process(`${load}    Call: { type: CallActivity, calledElement: Q }\n${step('Show', args)}${path('Start', 'Load', 'Call', 'Show', 'End')}`)}
Q:\n  type: Process\n  flowElements:\n${step('Inner', '1')}`;
  const cited = (condition: string): string => process(`${step('Count', '3 4')}${gateway('Enough', 'Few')}${path('Start', 'Count', 'Enough')}${flow('Many', 'Enough', 'End', condition)}${flow('Few', 'Enough', 'End')}`);
  const parted = (enough: number, weigh = '3'): string => process(`${step('Weigh', weigh, 'M')}${object('M')}${load}${step('Show', '{m} 1')}
${path('Start', 'Weigh', 'Load')}${flow('Many', 'Load', 'Show', `n >= ${enough}`)}${flow('Few', 'Load', 'End', `n < ${enough}`)}${path('Show', 'End')}`);
  const inclusive = process(`${load}${gateway('Any', 'Few', 'InclusiveGateway')}${path('Start', 'Load', 'Any')}${flow('Many', 'Any', 'End', 'n >= 5')}${flow('Few', 'Any', 'End')}`);
  const telling = (uri?: string): string => process(`${step('Load', '3 4', 'N')}${object('N', uri)}${step('Tell', '0 {n}')}${path('Start', 'Load', 'Tell', 'End')}`);
  const asking = (uri?: string): string => process(`${step('Ask', '', 'N')}${object('N', uri)}${reader('Show', '1', 'N')}${path('Start', 'Ask', 'Show', 'End')}`);
  const writing = (...order: string[]): string => store() + process(`${load}${step('Ask', '')}${step('Show', '{n} {s}')}${path('Start', 'Load', ...order, 'End')}`);
  const pool = `C:
  type: Collaboration
  participants: { One: { processRef: P }, Model: { type: studyflow:Actor, actorType: llm, instructions: "n is {n}" } }
  messageFlows: { M: { sourceRef: Send, targetRef: Model } }
${process(`${load}    Send: { type: SendTask }\n${path('Start', 'Load', 'Send', 'End')}`)}`;

  const CASES: [label: string, runs: [study: string, did: string][], answers?: Record<string, unknown>][] = [
    ['a gateway edited, and the branch never taken', [
      [alternatives('1 = 1', 'n >= 5 and m >= 3'), 'Which>To_A +A +Weigh Enough>Many'],
      [alternatives('1 = 1', 'n >= 5 and m >= 3'), 'Which=To_A =A =Weigh Enough=Many'],
      [alternatives('1 = 1', 'n >= 6 and m >= 3'), 'Which=To_A ~A ~Weigh Enough>Many'],
      [alternatives('1 = 2', 'n >= 6 and m >= 3'), 'Which>To_B +B ~Weigh Enough>Few'],
      [alternatives('1 = 2', 'n >= 6 and m >= 3'), 'Which=To_B =B =Weigh Enough=Few'],
    ]],
    ['a gateway that now goes past the step that had made the value again', [
      [past('1 = 1'), '+Load Which>Clean_It +Clean Merge>Merge_Show +Show'],
      [past('1 = 1'), '=Load Which=Clean_It =Clean Merge=Merge_Show =Show'],
      [past('1 = 2'), '~Load Which>Past Merge=Merge_Show +Show'],
    ]],
    ['and one that draws its way, at another ratio', [
      [allocated('2:1'), '+Load Which>Clean_It +Clean Merge>Merge_Show +Show'],
      [allocated('1:1'), '~Load Which>Past Merge=Merge_Show +Show'],
    ]],
    ['a gateway that now goes past the only step that makes the value', [
      [made('1 = 1'), 'Which>Made +Load Merge>Merge_Enough Enough>Many'],
      [made('1 = 2'), 'Which>Past Merge=Merge_Enough !Enough'],
    ]],
    ['a gateway whose way is deleted', [
      [graded(flow('Many', 'Enough', 'End', 'n >= 5'), flow('Some', 'Enough', 'End', 'n >= 2')), '+Load Enough>Many'],
      [graded(flow('Some', 'Enough', 'End', 'n >= 2')), '~Load Enough>Some'],
    ]],
    ['a gateway edited, between two steps that write what it reads', [[between(5), '+A Enough>Few +B'], [between(4), '=A Enough>Few =B']]],
    ['a value for a data store that JSON cannot hold, so that no record has it', [[spilled('1'), '+Load +Show'], [spilled('2'), '~Load +Show']]],
    ['an event that now ends a sub-process before the step in it that had written what is read', [
      [ended('1'), '+Load +Try +Set +Show'],
      [ended('1'), '=Load =Try =Set =Show'],
      [ended('fails'), '~Load !Try +Show'],
    ]],
    ['an event edited so that it no longer comes, then back again with what it leads to', [
      [watched('1 = 1', '{n} 1'), '+Load +Try +Show'],
      [watched('1 = 2', '{n} 1'), '=Load =Try'],
      [watched('1 = 1', '{n} 2'), '~Load =Try +Show'],
    ]],
    ['a data store edited to start at another value, then at one its reader fails on', [
      [started(1), '+Load +Show'],
      [started(2), '~Load +Show'],
      [started('x'), '~Load !Show'],
      [started('x'), '~Load !Show'],
    ]],
    ['a property of a step edited', [[owned(1), '+Load +Show'], [owned(2), '~Load +Show']]],
    ['a step that writes a file again, after another that now writes it otherwise', [
      [saved('1'), '+Load +Ready +Save'],
      [saved('2'), '~Load +Ready +Save'],
    ]],
    ['a file that is lost, and that the history cannot give back', [[lost, '+Load +Save'], [lost, '~Load +Save']]],
    ['a flow deleted, then a parameter edited', [
      [wired(1, path('Load', 'End')), '+Load +Show'],
      [wired(1), '=Load =Show'],
      [wired(2), '~Load +Show'],
    ]],
    ['a step that makes the value again, drawn to make another, then as before, then deleted', [
      [remade(clean('N')), '+Load +Clean +Show'],
      [remade(clean('N')), '=Load =Clean =Show'],
      [remade(clean('M')), '~Load +Clean +Show'],
      [remade(clean('N')), '~Load +Clean +Show'],
      [remade(), '~Load +Show'],
    ]],
    ['a step deleted with the one reference to the data store it wrote', [[set('Set'), '+Load +Set +Show'], [set(), '~Load +Show']]],
    ['two paths joined again, with nothing changed, then the step after them edited, which needs what a step in need of another made', [
      [joined('{m} 1'), '+Load +Weigh +Rest +Show'],
      [joined('{m} 1'), '=Load =Weigh =Rest =Show'],
      [joined('{m} 2'), '~Load =Rest ~Weigh +Show'],
    ]],
    ['two paths that write one data store, whichever comes last', [
      [raced, '+Load +X +Y +Z +B +Rest +A +Show'],
      [raced, '~Load =Rest =X =A =Y =Z =B +Show'],
    ]],
    ['a step after a called process', [[calling('{n} 1'), '+Load +Inner +Show'], [calling('{n} 2'), '~Load =Inner +Show']]],
    ['a condition that cites a step\'s result', [[cited('Count >= 5'), '+Count Enough>Many'], [cited('Count >= 6'), '~Count Enough>Many']]],
    ['a condition out of a step, read each run, and edited to lead to one that reads another value', [
      [parted(9), '+Weigh +Load'],
      [parted(9), '=Weigh ~Load'],
      [parted(5), '~Weigh ~Load +Show'],
    ]],
    ['the same, edited as the run stopped before it', [
      [parted(9), '+Weigh +Load'],
      [parted(5, 'fails'), '!Weigh'],
      [parted(5), '~Weigh ~Load +Show'],
    ]],
    ['a value drawn into a sub-process, with nothing changed', [[handed, '+Load +Show'], [handed, '=Load =Show']]],
    ['an inclusive gateway, which decides each run', [[inclusive, '+Load Any>Many'], [inclusive, '~Load Any>Many']]],
    ['a live step', [[telling(), '+Load +Tell'], [telling(), '~Load +Tell']], { Tell: 0 }],
    ['and of a value in a file, which it is handed', [[telling('package.json'), '+Load +Tell'], [telling('package.json'), '~Load +Tell']], { Tell: 0 }],
    ['what a live step makes in memory, new each run', [[asking(), '+Ask +Show'], [asking(), '+Ask +Show']], { Ask: 3 }],
    ['and in a file, the same again', [[asking('package.json'), '+Ask +Show'], [asking('package.json'), '+Ask =Show']], { Ask: 3 }],
    ['a live step that writes the state along no data edge, moved after a step that reads it', [
      [writing('Ask', 'Show'), '+Load +Ask +Show'],
      [writing('Show', 'Ask'), '~Load +Show +Ask'],
    ], { Ask: { state: { S_Store: 3 } } }],
    ['a pool a live runner plays', [[pool, '+Load +Send'], [pool, '~Load +Send']], { Model: 'ok' }],
  ];
  for (const [label, runs, answers] of CASES) {
    const run = folder(answers);
    for (const [i, [study, did]] of runs.entries()) expect.soft(await run(study), `${label}, run ${i + 1}`).toBe(did);
  }
});
