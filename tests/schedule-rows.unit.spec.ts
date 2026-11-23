import { expect, test } from '@playwright/test';

import { collectScheduleRows, tickLabel } from '@modeler/app/schedule/rows';
import { ancestorsOf, axisTicks, dependencyPath, layoutSchedule, OPEN_H, ROW_H, ROW_PAD } from '@modeler/features/schedule/layout';
import { loadYaml } from '../packages/canvas/tests/canvasHarness';

/** A timed step whose name cites the last run's state (docs/reference.qmd, "Placeholders"), then a gateway, then a timed step with a checklist. */
const STATE_YAML = `id: Defs_Schedule
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_Schedule:
  type: Process
  extensionElements:
    - type: studyflow:Study
  flowElements:
    Screening:
      type: Task
      name: Screening (n={reached})
      onset: T0
      duration: 1 week
      bounds: 100 100 100 80
      fill: "#d9e7d6"
      stroke: "#8cb26e"
    Eligible:
      type: ExclusiveGateway
      bounds: 250 120 40 40
    Baseline:
      type: Task
      name: Baseline
      onset: T0+1 week
      checklist: |-
        - [x] consent
        - [ ] MRI
        - [x] survey
        - [ ] bloods
        - [ ] tasks
      bounds: 350 100 100 80
    Flow_1:
      sourceRef: Screening
      targetRef: Eligible
      waypoint: 200,140 250,140
    Flow_2:
      sourceRef: Eligible
      targetRef: Baseline
      waypoint: 290,140 350,140
state:
  _meta:
    reached:
      Screening: 96
`;

test('a Schedule row wears its element\'s colours, waits on the scheduled steps upstream through a gateway, takes its progress from its checklist when it states none, and shows the last run\'s state where its name cites it; the model keeps the placeholder', () => {
  const { study } = loadYaml(STATE_YAML).canvas;
  const rows = collectScheduleRows({ study } as any);
  const [screening, baseline] = rows;
  expect(rows.map((row) => row.id)).toEqual(['Screening', 'Baseline']);
  expect(screening.label).toContain('96');
  expect(screening.label).not.toContain('{reached}');
  expect(screening).toMatchObject({ fill: '#d9e7d6', stroke: '#8cb26e', external: false });
  expect(rows.map((row) => row.after)).toEqual([[], ['Screening']]);
  expect(baseline.progressPct).toBe(40);
  expect(baseline.progressText).toBeTruthy();
  expect(study.get('Screening')?.name).toContain('{reached}');
});

test('a timer event lasts its delay, which the file writes once, on the timer', () => {
  const { study } = loadYaml(`id: Defs_Timer
schemas:
  studyflow: http://behaverse.org/schemas/studyflow/v1
Process_Timer:
  type: Process
  studyflow:Study: {}
  elements:
    Rest:
      type: IntermediateCatchEvent
      name: Three weeks
      onset: T0
      timer: P21D
layout:
  Rest: 100 100 36 36
`).canvas;
  expect(collectScheduleRows({ study } as any)).toMatchObject([{ id: 'Rest', duration: 'P21D', durationMin: 21 * 24 * 60 }]);
});

test('the time axis picks the smallest step that gives at most the ticks its width holds, labelled from T0', () => {
  const evenlySpaced = (ticks: number[]) => new Set(ticks.slice(1).map((t, i) => t - ticks[i])).size === 1;
  for (const [max, maxTicks] of [[51, undefined], [51, 3], [7, undefined], [7 * 24 * 60, undefined], [26 * 7 * 24 * 60, undefined]] as const) {
    const ticks = axisTicks(0, max, maxTicks);
    expect(ticks[0]).toBe(0);
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks.length).toBeLessThanOrEqual(maxTicks ?? 8);
    expect(ticks.at(-1)!).toBeLessThanOrEqual(max);
    expect(evenlySpaced(ticks)).toBe(true);
  }
  expect(axisTicks(0, 51, 3).length).toBeLessThan(axisTicks(0, 51).length);
  expect(tickLabel(0)).toBe('T0');
  expect(tickLabel(10)).toMatch(/^\+10/);
  expect(tickLabel(-5)).toMatch(/^-5/);
  // Wider spans read in larger units, so the number stays small.
  expect(tickLabel(1440)).toMatch(/\b1\b/);
  expect(tickLabel(20160)).toMatch(/\b2\b/);
});

/** In one pool and lane: a sub-process stating no timing, holding two timed tasks, and a timed task outside it; a second pool whose analysis a message starts. */
const GROUP_YAML = `id: Defs_ScheduleGroup
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Collab_Group:
  type: Collaboration
  participants:
    Pool_Site:
      name: Site
      processRef: Process_Group
      bounds: 50 20 700 300
    Pool_Lab:
      name: Lab
      processRef: Process_Lab
      bounds: 50 360 700 140
  messageFlows:
    Msg_Results:
      sourceRef: B
      targetRef: Analysis
      waypoint: 450,250 450,400
Process_Group:
  type: Process
  extensionElements:
    - type: studyflow:Study
  laneSets:
    LaneSet_Group:
      lanes:
        Lane_Ops:
          name: Ops
          flowNodeRef:
            - Setup
            - WP
          bounds: 80 20 670 300
  flowElements:
    Setup:
      type: Task
      name: Setup
      onset: T0
      duration: 1 d
      progress: done
      bounds: 100 100 100 80
    WP:
      type: SubProcess
      name: WP
      bounds: 250 50 400 200
      stroke: "#728cb9"
      flowElements:
        A:
          type: Task
          name: A
          onset: T0+1 d
          duration: 2 d
          progress: "50"
          bounds: 270 100 100 80
        B:
          type: Task
          name: B
          onset: T0+2 d
          duration: 3 d
          bounds: 400 100 100 80
Process_Lab:
  type: Process
  flowElements:
    Analysis:
      type: Task
      name: Analysis
      onset: T0+5 d
      duration: 2 d
      bounds: 400 400 100 80
`;

test('a pool, lane or sub-process holding scheduled elements is a group row ahead of them, with their span and mean progress when it states none', () => {
  const rows = collectScheduleRows({ study: loadYaml(GROUP_YAML).canvas.study } as any);
  expect(rows.map((row) => [row.id, row.parent, row.group])).toEqual([
    ['Pool_Site', undefined, true], ['Lane_Ops', 'Pool_Site', true],
    ['Setup', 'Lane_Ops', undefined], ['WP', 'Lane_Ops', true], ['A', 'WP', undefined], ['B', 'WP', undefined],
    ['Pool_Lab', undefined, true], ['Analysis', 'Pool_Lab', undefined],
  ]);
  // A message flow waits the same as a sequence flow: the analysis starts on B's message, across pools.
  expect(rows.find((row) => row.id === 'Analysis')!.after).toEqual(['B']);
  expect(rows[3]).toMatchObject({ onsetMin: 1440, durationMin: 4 * 1440, progressPct: 50, stroke: '#728cb9' });
  expect(rows[3].progressText).toBeTruthy();
  // The mean is over the children that state a progress, and says so: A alone, since B states none.
  expect(rows[3].progress).toBe('50% over 1 item');
  // The lane spans Setup and WP and averages them; the pool is the lane again.
  expect(rows[1]).toMatchObject({ label: 'Ops', onsetMin: 0, durationMin: 5 * 1440, progressPct: 75 });
  expect(rows[0]).toMatchObject({ label: 'Site', progressPct: 75 });
});

test('the chart puts every bar on one scale and an open group\'s column down over its rows; folding a group hides them, and their arrows leave from it', () => {
  const rows = collectScheduleRows({ study: loadYaml(GROUP_YAML).canvas.study } as any);
  const ancestors = ancestorsOf(rows);

  const open = layoutSchedule(rows, ancestors, new Set(), 100, 700);
  expect(open.scale).toEqual({ min: 0, max: 7 * 1440 });
  // A starts one day into the seven the study spans, and lasts two.
  expect(open.bars.get('A')).toMatchObject({ x: 100 + 100, w: 200 });
  const [wp, b] = [open.bars.get('WP')!, open.bars.get('B')!];
  expect(open.bands.find((band) => band.id === 'WP')).toMatchObject({ x: wp.x, w: wp.w, y: wp.y + OPEN_H, h: b.y + ROW_H - wp.y - OPEN_H });
  expect(open.edges.map((edge) => edge.key)).toEqual(['B->Analysis']);

  const folded = layoutSchedule(rows, ancestors, new Set(['WP']), 100, 700);
  expect(folded.visible.map((row) => row.id)).toEqual(['Pool_Site', 'Lane_Ops', 'Setup', 'WP', 'Pool_Lab', 'Analysis']);
  expect(folded.bands.map((band) => band.id)).toEqual(['Pool_Site', 'Lane_Ops', 'Pool_Lab']);
  expect(folded.edges.map((edge) => edge.key)).toEqual(['WP->Analysis']);
});

/** The x/y pairs a path visits, whatever commands join them. */
const points = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number).reduce<[number, number][]>((acc, n, i, all) => (i % 2 ? acc : [...acc, [n, all[i + 1]]]), []);

test('an arrow leaves the end of its bar, lands on the waiting bar, and turns back only in the gap beside the waiting row', () => {
  const from = { x: 0, y: 0, w: 100, stroke: '' };
  const twoDown = from.y + 2 * (ROW_H + ROW_PAD);
  const cases: [typeof from, typeof from][] = [
    [from, { x: 120, y: twoDown, w: 50, stroke: '' }],
    [from, { x: 60, y: twoDown, w: 50, stroke: '' }],
    [{ ...from, y: twoDown }, { x: 60, y: 0, w: 50, stroke: '' }],
    // A sliver of a bar under the end: landed on its middle, not looped around.
    [from, { x: 98, y: twoDown, w: 4, stroke: '' }],
  ];
  for (const [a, b] of cases) {
    const pts = points(dependencyPath(a, b));
    const [x0, y0] = pts[0];
    const [x1, y1] = pts.at(-1)!;
    const down = b.y > a.y;
    expect(x0).toBe(a.x + a.w);
    expect(y0).toBeGreaterThan(a.y);
    expect(y0).toBeLessThan(a.y + ROW_H);
    expect(x1).toBeGreaterThanOrEqual(b.x);
    expect(x1).toBeLessThan(b.x + b.w);
    expect(y1).toBe(down ? b.y : b.y + ROW_H);
    for (const [x, y] of pts) {
      expect(y).toBeGreaterThanOrEqual(Math.min(y0, y1));
      expect(y).toBeLessThanOrEqual(Math.max(y0, y1));
      // Any turn back over the columns it left happens within a row pad of the waiting bar, not beside the leaving one.
      if (x < x0) expect(Math.abs(y - y1)).toBeLessThanOrEqual(ROW_PAD);
    }
  }
  // The waiting bar spans 60..110 under the end at 100: a straight drop there, no turning back.
  const straight = points(dependencyPath(from, cases[1][1]));
  expect(straight.at(-1)![0]).toBe(100);
  expect(straight.every(([x]) => x === 100)).toBe(true);
});

test('a row that states no onset starts where the rows it waits on end, and places the rows after it in turn', () => {
  const { study } = loadYaml(`id: Defs_Wait
schemas:
  studyflow: http://behaverse.org/schemas/studyflow/v1
Process_Wait:
  type: Process
  studyflow:Study: {}
  elements:
    Session_1:
      type: SubProcess
      name: Session 1
      onset: T0+5min
      duration: 10min
      elements: {}
    Rest:
      type: IntermediateCatchEvent
      name: Rest
      timer: PT5M
    Debrief:
      type: Task
      name: Debrief
      progress: todo
    Return:
      type: Task
      name: Return
      onset: T0+20min
      duration: 10min
    F1: {source: $Session_1, target: $Rest}
    F2: {source: $Rest, target: $Debrief}
    F3: {source: $Debrief, target: $Return}
layout:
  Session_1: {bounds: 100 100 150 64, expanded: false}
  Rest: 300 114 36 36
  Debrief: 380 100 100 64
  Return: 520 100 100 64
`).canvas;
  const rows = collectScheduleRows({ study } as any);
  const row = (id: string) => rows.find((r) => r.id === id)!;
  // The rest lasts its timer's five minutes from the end of the session; the debrief, with no duration of its own, starts when the rest ends.
  expect(row('Rest')).toMatchObject({ onsetMin: 15, durationMin: 5, onsetInferred: true, after: ['Session_1'] });
  expect(row('Debrief')).toMatchObject({ onsetMin: 20, onsetInferred: true, after: ['Rest'] });
  // A stated onset stays as written.
  expect(row('Return')).toMatchObject({ onsetMin: 20, after: ['Debrief'] });
  expect(row('Return').onsetInferred).toBeUndefined();
  expect(row('Session_1').onsetInferred).toBeUndefined();
});
