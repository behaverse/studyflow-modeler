import { expect, test } from '@playwright/test';

import type { Canvas } from '@canvas/index.ts';
import { INK } from '@canvas/view/theme.ts';
import { BPMN } from '@core/constants.ts';
import { xmlToStudy } from '@core/document';
import { CHROME } from '@canvas/render/labels.ts';
import { edgeDashArray } from '@canvas/render/renderer.ts';
import { LINE_HEIGHT } from '@canvas/study/text.ts';
import { choreographyBandHeight, PARTICIPANT_BAND } from '@core/document/outline.ts';

import { boundsOf, canvasOn, edge, graphicsOf, hitAt, loadCanvas, loadYaml, node, pictureOf, svgOf, waypointsOf } from './canvasHarness';
import { freshMetamodel, studyModel } from '@tests/schemas';
import { exampleNames, exampleXml } from '@tests/utils';

/**
 * The drawing, read back out of the SVG. Every shipped example imports one to one:
 * one `<g class="sf-shape">` per `BPMNShape`, translated to its `dc:Bounds`, and one
 * connection path per `BPMNEdge` through its `di:waypoint`. The tests after that pin
 * what a type draws that its DI does not say.
 */

/** The point a path's opening `M` names. */
function pathStart(d: string): { x: number; y: number } {
  const m = d.match(/^\s*M\s*(-?[\d.]+)[ ,]+(-?[\d.]+)/);
  if (!m) throw new Error(`no move-to in ${d}`);
  return { x: Number(m[1]), y: Number(m[2]) };
}

/**
 * Where a path's arcs sit: the midpoint of each `A` command's chord (the point before
 * it and its endpoint). A crossing jump is an arc centred on the crossing.
 */
function arcMidpoints(d: string): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  let at = { x: 0, y: 0 };
  for (const m of d.matchAll(/([MLA])\s*((?:-?[\d.]+[\s,]*)+)/g)) {
    const nums = m[2].trim().split(/[\s,]+/).map(Number);
    const end = { x: nums[nums.length - 2], y: nums[nums.length - 1] };
    if (m[1] === 'A') points.push({ x: (at.x + end.x) / 2, y: (at.y + end.y) / 2 });
    at = end;
  }
  return points;
}

/** Parse `translate(x, y)` off a group; a group at the origin carries no transform. */
function translateOf(g: Element | undefined): { x: number; y: number } {
  const t = g?.getAttribute('transform') ?? '';
  const m = t.match(/translate\(\s*(-?[\d.]+)[ ,]+(-?[\d.]+)\s*\)/);
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 };
}

for (const name of exampleNames) {
  test(`${name}: renders to SVG mirroring its DI`, async () => {
    const model = await xmlToStudy(await exampleXml(name), freshMetamodel());
    const drawings = Object.entries(model.study.layout);
    const shapes = drawings.filter(([, drawing]) => 'bounds' in drawing);
    const edges = drawings.filter(([, drawing]) => 'waypoint' in drawing);

    // (a) A full render, and a picture of it, do not throw.
    const warnings: string[] = [];
    const canvas = canvasOn(model, { onWarning: (w: string) => warnings.push(w) });
    const svg = pictureOf(canvas.study);
    expect(svg, `${name}: produces an SVG string`).toContain('<svg');
    expect(svg.length, `${name}: SVG is non-empty`).toBeGreaterThan(0);

    const root = svgOf(canvas);

    // (b) One shape group per BPMNShape, translated to its dc:Bounds origin.
    const shapeGroups = root.querySelectorAll('g.sf-shape');
    expect(shapeGroups.length, `${name}: one <g.sf-shape> per BPMNShape`).toBe(
      shapes.length,
    );
    for (const [id, drawing] of shapes) {
      const g = graphicsOf(canvas, id);
      expect(g, `${name}: shape ${id} has a rendered group`).toBeTruthy();
      expect(g!.getAttribute('data-element-type')).toBe(model.host(model.get(id)!));
      const { x, y } = boundsOf(drawing)!;
      expect(translateOf(g), `${name}: shape ${id} sits at its DI bounds`).toEqual({ x, y });
    }

    // (c) One line per BPMNEdge, through its di:waypoint list. The path rounds its
    // corners, so the waypoints are compared as `data-waypoints` keeps them.
    const lines = root.querySelectorAll('path.sf-connection-line');
    expect(lines.length, `${name}: one connection <path> per BPMNEdge`).toBe(
      edges.length,
    );
    for (const [id, drawing] of edges) {
      const g = graphicsOf(canvas, id);
      expect(g, `${name}: edge ${id} has a rendered group`).toBeTruthy();
      const line = g!.querySelector('path.sf-connection-line');
      expect(line, `${name}: edge ${id} draws a connection path`).toBeTruthy();
      const waypoints = waypointsOf(drawing)!;
      expect(line!.getAttribute('data-waypoints')).toBe(waypoints.map((wp) => `${wp.x},${wp.y}`).join(' '));
      // The drawn geometry still starts at the first waypoint, whatever the
      // corners in between do (arcs are cut out of a corner, never added around it).
      const first = waypoints[0];
      expect(pathStart(line!.getAttribute('d')!), `${name}: edge ${id} starts at its first waypoint`).toEqual({ x: first.x, y: first.y });
    }

    // (d) A caption draws its name whole, however narrow its DI box: a word wider than the box is not cut short.
    for (const caption of canvas.study.list({ kind: 'label' })) {
      expect(textsOf(canvas, caption.id).join(' '), `${name}: caption of ${caption.owner}`).not.toContain('…');
    }
  });
}

// --- artifact captions -------------------------------------------------------

/** Render one example and hand back its canvas. */
async function render(name: string): Promise<Canvas> {
  return (await loadCanvas(await exampleXml(name))).canvas;
}

/** The `<text>` lines the renderer drew inside an element's `<g>`. */
function textsOf(canvas: Canvas, id: string): string[] {
  const g = graphicsOf(canvas, id);
  return g ? Array.from(g.querySelectorAll('text')).map((t) => t.textContent ?? '') : [];
}

/** The one of those lines that reads `content`, whatever order they were drawn in. */
function textAt(canvas: Canvas, id: string, content: string): SVGTextElement {
  const found = Array.from(graphicsOf(canvas, id)!.querySelectorAll('text')).find((t) => t.textContent === content);
  if (!found) throw new Error(`${id} draws no "${content}" (it draws ${JSON.stringify(textsOf(canvas, id))})`);
  return found;
}

test('a group is captioned from its categoryValue, centred across the frame', async () => {
  const canvas = await render('kitchensink');
  // The caption is not the group's `name` (it has none): BPMN keeps it on the
  // referenced `bpmn:CategoryValue`.
  for (const id of ['Group_BpmnEvents', 'Group_BpmnGateways', 'Group_Exec']) {
    const { model } = canvas.study;
    const caption = model.get(String(node(canvas, id).element.categoryValueRef))?.value as string | undefined;
    expect(caption, `${id} has a category value`).toBeTruthy();
    expect(textsOf(canvas, id), id).toEqual([caption]);
  }

  const group = node(canvas, 'Group_BpmnEvents');
  const text = graphicsOf(canvas, 'Group_BpmnEvents')!.querySelector('text')!;
  // Node-local coordinates: horizontally centred on the frame.
  expect(Number(text.getAttribute('x'))).toBeCloseTo(group.width / 2, 6);
  expect(text.getAttribute('text-anchor')).toBe('middle');
});

test('a text annotation draws its `text`, wrapped — not its `name`', async () => {
  const canvas = await render('kitchensink');
  const lines = textsOf(canvas, 'Bd_Annotation');
  const note = node(canvas, 'Bd_Annotation').element;
  expect(lines.length).toBeGreaterThan(1);
  // The text, the whole text, and nothing else: a `name` is a placeholder BPMN does
  // not display, so it is not drawn.
  expect(lines.join(' ')).toBe(note.text);
  // A note reads left by default, and says so: its `font` may align it otherwise.
  expect(graphicsOf(canvas, 'Bd_Annotation')!.querySelector('text')!.getAttribute('text-anchor')).toBe('start');
});

/** Names too long for the band between the glyph and marker rows, on tasks that draw a bottom marker. */
const MARKED_YAML = `id: Defs_Marked
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_Marked:
  type: Process
  flowElements:
    Implemented:
      type: ServiceTask
      name: Congruency effect (Flanker RT and accuracy)
      implementation: python://stats.congruency
      bounds: 100 100 140 80
    Looped:
      type: Task
      name: Divergence (classifier vs random baseline)
      loopCharacteristics:
        type: StandardLoopCharacteristics
      bounds: 300 100 100 80
`;

test('a wrapped name never runs into the marker row of a task that draws a marker', async () => {
  const { canvas } = loadYaml(MARKED_YAML);
  for (const id of ['Implemented', 'Looped']) {
    const lines = [...graphicsOf(canvas, id)!.querySelectorAll('text')];
    expect(lines.length, id).toBeGreaterThan(2);
    const lastBottom = Math.max(...lines.map((t) => Number(t.getAttribute('y')))) + LINE_HEIGHT / 2;
    expect(lastBottom, id).toBeLessThanOrEqual(node(canvas, id).height - CHROME.foot);
  }
});

/**
 * Every type the rules call a data shape must also draw as one. `bpmn:DataStore`
 * is in the rules' set (so associations can be drawn to it); left out of the
 * renderer's, it would fall through to the unknown-vocabulary rect, and the cropper's
 * data-store branch, which lives under the `'data'` category, would be unreachable.
 */
const DATA_YAML = `id: Defs_Data
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Store_1:
  type: DataStore
  name: Vault
  bounds: 100 100 50 50
Process_Data:
  type: Process
  flowElements:
    StoreRef_1:
      type: DataStoreReference
      name: Ref
      dataStoreRef: Store_1
      bounds: 200 100 50 50
    ObjRef_1:
      type: DataObjectReference
      name: Obj
      bounds: 300 100 36 50
`;

test('a bare bpmn:DataStore draws as a cylinder, like a data store REFERENCE', async () => {
  const { canvas } = loadYaml(DATA_YAML);
  const pathOf = (id: string): string => graphicsOf(canvas, id)!.querySelector('path')!.getAttribute('d') ?? '';

  // A cylinder: the body path opens with the lid's elliptical arc.
  expect(pathOf('Store_1')).toContain('A');
  expect(pathOf('Store_1')).toBe(pathOf('StoreRef_1'));
  // …and it is not the unknown-vocabulary fallback, which is a rounded <rect>.
  expect(graphicsOf(canvas, 'Store_1')!.querySelector('rect')).toBeNull();

  // A data object still draws as the dog-eared page (no arcs at all).
  expect(pathOf('ObjRef_1')).not.toContain('A');
});

test('a choreography task draws its name in the MIDDLE band, and shades the band that does not initiate', async () => {
  const canvas = await render('choreography_demo');
  const task = node(canvas, 'Consent');
  const g = graphicsOf(canvas, 'Consent')!;
  const name = Array.from(g.querySelectorAll('text')).find((t) => t.textContent === 'Give consent')!;
  // The name is drawn inside a nested group translated down by one band height, so
  // its effective y is the local y plus that shift.
  const shift = translateOf(name.parentElement as Element).y;
  expect(shift).toBeCloseTo(choreographyBandHeight(task.height), 6);
  // Dead centre of the 20…70 middle band, where `labelBounds` opens the editor,
  // rather than sitting on the top divider, where an un-nested draw would put it.
  expect(shift + Number(name.getAttribute('y'))).toBeCloseTo(task.height / 2, 6);

  // The initiating participant's band has the task's plain fill; the other is shaded.
  const bandFills = (id: string) => Array.from(graphicsOf(canvas, id)!.querySelectorAll('path[data-band]'))
    .map((band) => band.getAttribute('fill'));
  expect(bandFills('Consent'), 'Subject, on top, initiates').toEqual([INK.fill, INK.band]);
  expect(bandFills('Round'), 'Experimenter, below, initiates').toEqual([INK.band, INK.fill]);
});

test('a coloured choreography task shades its receiving band deeper in its own hue, not towards grey', async () => {
  const canvas = await render('choreography_demo');
  const fill = '#f1d0cd';
  canvas.study.style({ ids: ['Consent'], fill });
  const band = graphicsOf(canvas, 'Consent')!.querySelector('path[data-band="bottom"]')!.getAttribute('fill')!;
  const channels = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
  expect(Math.max(...channels(band)), 'darker').toBeLessThan(Math.max(...channels(fill)));
  expect(spread(channels(band)), 'more colour, not less').toBeGreaterThan(spread(channels(fill)));
});

test('a choreography task\'s stroke colours its name and the names on its bands, and its font over that', async () => {
  const canvas = await render('choreography_demo');
  const inks = () => ['Subject', 'Give consent', 'Experimenter'].map((text) => textAt(canvas, 'Consent', text).getAttribute('fill'));
  canvas.study.style({ ids: ['Consent'], stroke: '#ac5a54' });
  expect(inks()).toEqual(['#ac5a54', '#ac5a54', '#ac5a54']);
  canvas.study.style({ ids: ['Consent'], font: { color: '#4a6f9c' } });
  expect(inks()).toEqual(['#4a6f9c', '#4a6f9c', '#4a6f9c']);
  canvas.study.style({ ids: ['Consent'], stroke: null, font: { color: null } });
  expect(inks()).toEqual([INK.text, INK.text, INK.text]);
});

// --- edges ---------------------------------------------------------------------

/** `Start_1 → Task_1 → End_1`: Flow_1 keeps a hand-drawn kink, Flow_2 is straight. */
const KINKED_YAML = `id: Defs_1
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_1:
  type: Process
  flowElements:
    Start_1:
      type: StartEvent
      bounds: 100 100 36 36
    Task_1:
      type: Task
      name: Task
      bounds: 200 80 100 80
    End_1:
      type: EndEvent
      bounds: 400 100 36 36
    Flow_1:
      sourceRef: Start_1
      targetRef: Task_1
      waypoint: 136,118 180,140 200,120
    Flow_2:
      sourceRef: Task_1
      targetRef: End_1
      waypoint: 300,120 400,118
`;

test('a routed edge renders as a path whose corners are quarter-arcs', async () => {
  const { canvas } = loadYaml(KINKED_YAML);
  const flow1 = edge(canvas, 'Flow_1');
  expect(flow1.waypoints.length).toBeGreaterThan(2);

  const line = graphicsOf(canvas, 'Flow_1')!.querySelector('path.sf-connection-line')!;
  const d = line.getAttribute('d')!;
  // One arc per corner, cut out of the waypoints rather than added around them.
  // The raw list is still on the element for anything that reads geometry.
  expect(d.startsWith('M ')).toBe(true);
  expect((d.match(/ A /g) ?? []).length).toBe(flow1.waypoints.length - 2);
  expect(line.getAttribute('data-waypoints'))
    .toBe(flow1.waypoints.map((p) => `${p.x},${p.y}`).join(' '));
  // The straight two-point flow has nothing to round.
  const straight = graphicsOf(canvas, 'Flow_2')!.querySelector('path.sf-connection-line')!;
  expect(straight.getAttribute('d')).not.toContain(' A ');
});

/** A horizontal flow at y=120 with two tasks above and below it, for a vertical flow to cross. */
const CROSSING_YAML = `id: Defs_Cross
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_1:
  type: Process
  flowElements:
    Left:
      type: Task
      bounds: 100 80 100 80
    Right:
      type: Task
      bounds: 400 80 100 80
    Top:
      type: Task
      bounds: 250 -100 100 80
    Bottom:
      type: Task
      bounds: 250 300 100 80
    Flow_Across:
      sourceRef: Left
      targetRef: Right
      waypoint: 200,120 400,120
`;

test('the flatter run jumps over the steeper edge it crosses, on either side of the drawing', async () => {
  const { canvas } = loadYaml(CROSSING_YAML);
  const across = graphicsOf(canvas, 'Flow_Across')!.querySelector('path.sf-connection-line')!;
  const pathOf = (id: string): string => graphicsOf(canvas, id)!.querySelector('path.sf-connection-line')!.getAttribute('d')!;
  const jumpsIn = (id: string) => arcMidpoints(pathOf(id));
  expect(jumpsIn('Flow_Across')).toEqual([]);

  /** A flow from Top to Bottom, routed through `waypoints`. */
  const connectThrough = (waypoints: { x: number; y: number }[]) => {
    const { id } = canvas.study.connect({ from: 'Top', to: 'Bottom' });
    canvas.study.reroute({ id: id!, waypoints });
    return edge(canvas, id!);
  };

  // The vertical flow lands after the horizontal one was drawn: the crossing still cuts a
  // semicircle into the horizontal path, centred on x=300, and leaves the vertical one straight.
  const down = connectThrough([{ x: 300, y: -20 }, { x: 300, y: 300 }]);
  expect(jumpsIn('Flow_Across')).toEqual([{ x: 300, y: 120 }]);
  expect(jumpsIn(down.id)).toEqual([]);
  expect(across.getAttribute('data-waypoints')).toBe('200,120 400,120');

  // A slant across both: flatter than the vertical, so it jumps that; steeper than the
  // horizontal, so the horizontal jumps it (at x=275, its own arc apart from the first).
  const slant = connectThrough([{ x: 100, y: -20 }, { x: 500, y: 300 }]);
  expect(jumpsIn('Flow_Across')).toEqual([{ x: 275, y: 120 }, { x: 300, y: 120 }]);
  expect(jumpsIn(slant.id)).toHaveLength(1);
  expect(jumpsIn(down.id)).toEqual([]);

  // Only the paths near an edit are re-cut, so a hop must still go when what it crossed moves away, or goes.
  canvas.study.reroute({ id: down.id, waypoints: [{ x: 600, y: -20 }, { x: 600, y: 300 }] });
  expect(jumpsIn('Flow_Across')).toEqual([{ x: 275, y: 120 }]);
  canvas.study.remove({ ids: [slant.id] });
  expect(jumpsIn('Flow_Across')).toEqual([]);
});

/**
 * Two pools and the message flow between them. No shipped example carries one, and
 * BPMN gives it a notation of its own: "a dashed line with an open circle at the
 * start and an open arrowhead at the end". The circle is what tells it apart from an
 * association, which is dashed too.
 */
const MESSAGE_YAML = `id: Defs_Msg
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Collab_1:
  type: Collaboration
  participants:
    Pool_A:
      name: A
      processRef: Process_A
      bounds: 100 100 400 150
      isHorizontal: true
    Pool_B:
      name: B
      processRef: Process_B
      bounds: 100 300 400 150
      isHorizontal: true
  messageFlows:
    Msg_1:
      sourceRef: Task_A
      targetRef: Task_B
      waypoint: 250,215 250,335
Process_A:
  type: Process
  flowElements:
    Task_A:
      type: Task
      name: A
      bounds: 200 135 100 80
Process_B:
  type: Process
  flowElements:
    Task_B:
      type: Task
      name: B
      bounds: 200 335 100 80
`;

/** A task with three boundary events: one that ends it, one that leaves it running, and an error event that says
 * it leaves the task running and ends it all the same. */
const BOUNDARY_YAML = `id: Defs_Boundary
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_1:
  type: Process
  flowElements:
    Task_1:
      type: Task
      name: Play
      bounds: 200 100 300 80
    Ends:
      type: BoundaryEvent
      attachedToRef: Task_1
      eventDefinitions:
        - type: TimerEventDefinition
      bounds: 232 162 36 36
    Beside:
      type: BoundaryEvent
      attachedToRef: Task_1
      cancelActivity: false
      eventDefinitions:
        - type: TimerEventDefinition
      bounds: 332 162 36 36
    Fails:
      type: BoundaryEvent
      attachedToRef: Task_1
      cancelActivity: false
      eventDefinitions:
        - type: ErrorEventDefinition
      bounds: 432 162 36 36
`;

test('a boundary event is drawn with dashed rings only when it leaves its activity running', async () => {
  const { canvas } = loadYaml(BOUNDARY_YAML);
  const rings = (id: string): (string | null)[] => Array.from(graphicsOf(canvas, id)!.querySelectorAll('circle'))
    .map((ring) => ring.getAttribute('stroke-dasharray'));
  // BPMN draws an interrupting event with solid rings, and an error event always ends its activity.
  expect([rings('Ends'), rings('Beside'), rings('Fails')]).toEqual([[null, null], ['4,3', '4,3'], [null, null]]);
});

test('a message flow is dashed AND starts with the open circle BPMN gives it', async () => {
  const { canvas } = loadYaml(MESSAGE_YAML);
  const line = graphicsOf(canvas, 'Msg_1')!.querySelector('.sf-connection-line')!;

  expect(line.getAttribute('stroke-dasharray')).toMatch(/^\d+[\s,]+\d+$/);
  const markerAt = (end: 'start' | 'end'): Element => {
    const id = line.getAttribute(`marker-${end}`)?.match(/^url\(#([^)]+)\)$/)?.[1];
    const marker = id && svgOf(canvas).querySelector(`marker#${id}`);
    if (!marker) throw new Error(`no marker-${end} defined in the SVG`);
    return marker;
  };
  // An arrowhead at the end, and a marker of its own at the start.
  expect(markerAt('end').querySelector('path, polygon')).not.toBeNull();
  expect(markerAt('start')).not.toBe(markerAt('end'));

  // The marker is a real hollow circle: filled with the ink's fill so the line does not
  // show through its middle, as an attribute so an exported SVG (no stylesheet, no CSS
  // variables) paints it white rather than black.
  const marker = markerAt('start').querySelector('circle')!;
  expect(marker, 'an open circle').not.toBeNull();
  expect(marker.getAttribute('fill')).toBe(INK.fill);
  expect(marker.getAttribute('stroke')).toBe('context-stroke');
});

/**
 * `{count}` in a name draws its run-state value (docs/reference.qmd, "Run state"), in the internal
 * caption and the external label element alike, on the canvas and in a picture; the model keeps the raw name.
 * A data store reference with no name draws its store's.
 */
const STATE_YAML = `id: Defs_State
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Tally:
  type: DataStore
  name: tally
Process_State:
  type: Process
  extensionElements:
    - type: studyflow:Study
  flowElements:
    Task_1:
      type: Task
      name: Screen (n={count}, reached {reached})
      bounds: 100 100 100 80
    Excluded_Pre:
      type: EndEvent
      name: Excluded (n={count})
      bounds: 300 120 36 36
      label: 280 160 80 14
    Flow_1:
      name: excluded (n={reached})
      sourceRef: Task_1
      targetRef: Excluded_Pre
      waypoint: 200,140 300,138
      label: 220 118 70 14
    Tally_Ref:
      type: DataStoreReference
      dataStoreRef: Tally
      bounds: 125 220 50 50
      label: 120 275 60 14
state:
  Excluded_Pre:
    count: 3
  _meta:
    reached:
      Task_1: 2
      Flow_1: 1
`;

test('a drawn label shows the run state its placeholders name; the model keeps the raw name', async () => {
  const model = studyModel(STATE_YAML);
  const canvas = canvasOn(model);

  // The external label of the end event: resolved from its own state entry.
  const captionOf = (of: typeof canvas, owner: string): string => of.study.list({ kind: 'label' }).find((caption) => caption.owner === owner)!.id;
  const labelId = captionOf(canvas, 'Excluded_Pre');
  expect(textsOf(canvas, labelId).join(' ')).toBe('Excluded (n=3)');
  // The task has no `count` in scope: its placeholder stays as written; `{reached}` resolves from `_meta.reached`.
  expect(textsOf(canvas, 'Task_1').join(' ')).toBe('Screen (n={count}, reached 2)');
  // A sequence flow's label too, from the flow's own count.
  const flowLabel = captionOf(canvas, 'Flow_1');
  expect(textsOf(canvas, flowLabel).join(' ')).toBe('excluded (n=1)');
  // A data store reference with no name of its own draws its store's.
  expect(textsOf(canvas, captionOf(canvas, 'Tally_Ref')).join(' ')).toBe('tally');
  // Serialization is untouched.
  expect(model.get('Excluded_Pre')!.name).toBe('Excluded (n={count})');
  expect(model.get('Tally_Ref')!.name).toBeUndefined();

  // A picture shows what the view shows (the caption wraps after its first word).
  expect(pictureOf(canvas.study)).toContain('>(n=3)</text>');
});

/**
 * A cognitive task in the pool of the participant who takes it: a choreography task
 * typed `cognitive:CognitiveTask`, naming that participant.
 */
const COGNITIVE_YAML = `id: Defs_Cog
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Collab_Cog:
  type: Collaboration
  participants:
    Pool_Seat:
      name: Robot
      processRef: Process_Cog
      bounds: 100 100 500 200
      isHorizontal: true
Process_Cog:
  type: Process
  flowElements:
    Play:
      type: ChoreographyTask
      extensionElements:
        - type: cognitive:CognitiveTask
          platform: psychopy
      name: N-back
      participantRef:
        - Pool_Seat
      bounds: 200 140 160 120
`;

test('a cognitive task shows its presenter and the pool it names, and renaming the pool redraws it', async () => {
  const { canvas } = loadYaml(COGNITIVE_YAML);
  // The upper band is the type's `meta.choreographyBandLabel` (`<platform>`), the lower the participant.
  expect(textsOf(canvas, 'Play')).toEqual(expect.arrayContaining(['psychopy', 'Robot']));

  canvas.study.set({ id: 'Pool_Seat', attribute: 'name', value: 'Volunteer' });
  expect(textsOf(canvas, 'Play')).toEqual(expect.arrayContaining(['Volunteer']));
  expect(textsOf(canvas, 'Play')).not.toContain('Robot');
});

// --- sub-processes -------------------------------------------------------------------

/**
 * An expanded sub-process with a flow between its children, and a collapsed one with a
 * child of its own and a data output association to a data object beside it.
 */
const SUBPROCESS_YAML = `id: Defs_Sub
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_Sub:
  type: Process
  flowElements:
    Start:
      type: StartEvent
      bounds: 100 122 36 36
    Expanded:
      type: SubProcess
      name: Expanded
      flowElements:
        First:
          type: Task
          bounds: 230 100 100 80
        Second:
          type: Task
          bounds: 450 100 100 80
        Inner_Flow:
          sourceRef: First
          targetRef: Second
          waypoint: 330,140 450,140
      bounds: 200 40 400 200
      isExpanded: true
    Into_Expanded:
      sourceRef: Start
      targetRef: Expanded
      waypoint: 136,140 200,140
    Collapsed:
      type: SubProcess
      name: Collapsed
      dataOutputAssociations:
        Writes:
          targetRef: Record
          waypoint: 300,340 360,340
      flowElements:
        Hidden:
          type: Task
          bounds: 400 500 100 80
      bounds: 200 300 100 80
      isExpanded: false
    Record:
      type: DataObjectReference
      name: Record
      dataObjectRef: Record_Data
      bounds: 360 315 36 50
    Record_Data:
      type: DataObject
`;

test('an expanded sub-process draws the flows between its children over its frame', async () => {
  // Paint order is the one element layer's. A flow inside a container once sat in a layer
  // under every shape, where the container's opaque frame painted over it.
  const { canvas } = loadYaml(SUBPROCESS_YAML);
  const order = Array.from(svgOf(canvas).querySelectorAll('[data-layer="elements"] > g'))
    .map((g) => g.getAttribute('data-element-id'));
  expect(order.indexOf('Inner_Flow')).toBeGreaterThan(order.indexOf('Expanded'));
  expect(graphicsOf(canvas, 'Inner_Flow')!.getAttribute('display')).toBeNull();
  // A root-level flow still passes under the shape it points at.
  expect(order.indexOf('Into_Expanded')).toBeLessThan(order.indexOf('Expanded'));
});

/** A process divided into its own lanes, with no pool: a note and a data object inside the lane stay at the lane's depth. */
const LANES_YAML = `id: Defs_Lanes
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_Lanes:
  type: Process
  laneSets:
    Lanes:
      lanes:
        Lane_A:
          name: A
          flowNodeRef:
            - Step
          bounds: 0 0 600 200
  flowElements:
    Step:
      type: Task
      bounds: 60 60 100 80
    Record:
      type: DataObjectReference
      bounds: 300 75 36 50
  artifacts:
    Note:
      text: A note on the record
      bounds: 420 70 120 40
    Note_Link:
      sourceRef: Note
      targetRef: Record
      waypoint: 420,90 336,100
`;

test('a lane paints under what its depth draws on it: a note\'s link in a process\'s own lanes shows', async () => {
  // A lane's fill is opaque. The link once ranked with the edges at the lane's depth, under the lane.
  const { canvas } = loadYaml(LANES_YAML);
  const order = Array.from(svgOf(canvas).querySelectorAll('[data-layer="elements"] > g'))
    .map((g) => g.getAttribute('data-element-id'));
  for (const id of ['Note_Link', 'Note', 'Record']) expect(order.indexOf(id), id).toBeGreaterThan(order.indexOf('Lane_A'));
});

test('a collapsed sub-process hides its contents but draws its own data associations', async () => {
  // A data association is held by its activity, but it sits beside it: it once
  // counted as the collapsed container's content and went hidden with it.
  const { canvas } = loadYaml(SUBPROCESS_YAML);
  expect(graphicsOf(canvas, 'Hidden')!.getAttribute('display')).toBe('none');
  expect(graphicsOf(canvas, 'Writes')!.getAttribute('display')).toBeNull();
});

test('a picture draws what a view shows: an expanded container\'s contents, a collapsed one\'s not, and in a scope only its contents', async () => {
  const { canvas } = loadYaml(SUBPROCESS_YAML);
  const drawn = (svg: string): string[] => [...svg.matchAll(/data-element-id="([^"]+)"/g)].map(([, id]) => id).sort();

  expect(drawn(pictureOf(canvas.study))).toEqual(
    ['Collapsed', 'Expanded', 'First', 'Inner_Flow', 'Into_Expanded', 'Record', 'Record_label', 'Second', 'Start', 'Writes'],
  );
  expect(drawn(pictureOf(canvas.study, { scope: 'Collapsed' }))).toEqual(['Hidden']);
});

/** A resolver that answers every marker key, so markers draw as real SVG. */
const ICONS = { iconResolver: () => ({ content: '<path d="M0 0h24v24H0z"/>', viewBox: '0 0 24 24' }) };

/** A pool of four subjects, its process divided into lanes inside an expanded sub-process, both BPMN's own. */
const DIVIDED_YAML = `id: Defs_Divided
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
C:
  type: Collaboration
  participants:
    Pool_Subjects:
      name: Subjects
      participantMultiplicity:
        maximum: 4
      processRef: P
      bounds: 40 40 800 400
P:
  type: Process
  flowElements:
    Session:
      type: SubProcess
      name: Session
      laneSets:
        LaneSet_Session:
          lanes:
            Lane_Screen:
              name: Screen
              flowNodeRef:
                - S0
              bounds: 130 100 570 130
            Lane_Model:
              name: Model
              bounds: 130 230 570 130
      flowElements:
        S0:
          type: StartEvent
          bounds: 200 140 36 36
      bounds: 100 100 600 260
`;

test('a sub-process divided into lanes draws them inside its frame, as a pool draws its own', async () => {
  const { canvas } = loadYaml(DIVIDED_YAML);
  const frame = node(canvas, 'Session');
  for (const [id, name] of [['Lane_Screen', 'Screen'], ['Lane_Model', 'Model']]) {
    const lane = node(canvas, id);
    // Drawn, inside the sub-process's own frame, and stacked vertically inside it.
    expect(lane.parent, `${id} sits in the sub-process`).toBe(frame);
    expect(lane.x, id).toBeGreaterThanOrEqual(frame.x);
    expect(lane.x + lane.width, id).toBeLessThanOrEqual(frame.x + frame.width);
    expect(lane.y, id).toBeGreaterThanOrEqual(frame.y);
    expect(lane.y + lane.height, id).toBeLessThanOrEqual(frame.y + frame.height);
    expect(translateOf(graphicsOf(canvas, id)!), `${id} sits at its DI bounds`).toEqual({ x: lane.x, y: lane.y });
    // A band with a rotated title on the left, like a pool's lane.
    expect(textsOf(canvas, id), id).toEqual([name]);
    expect(graphicsOf(canvas, id)!.querySelector('text')!.getAttribute('transform')).toMatch(/^rotate\(-90/);
  }
  // The lanes stack: the second starts where the first ends.
  expect(node(canvas, 'Lane_Model').y).toBe(node(canvas, 'Lane_Screen').y + node(canvas, 'Lane_Screen').height);
  // A node the lane claims by `flowNodeRef` is a child of it, and so of the sub-process.
  expect(node(canvas, 'S0').parent).toBe(node(canvas, 'Lane_Screen'));

  // A sub-process captions its top strip, not a title band, so its own multi-instance marker has nowhere
  // else to go and stays in the foot row, where its filled bottom lane must still stop above it.
  const mi = loadYaml(DIVIDED_YAML
    .replace('      name: Session\n', '      name: Session\n      loopCharacteristics:\n        type: MultiInstanceLoopCharacteristics\n        isSequential: false\n')
    .replace('              name: Model\n', '              name: Model\n              fill: "#e8eef5"\n'), ICONS).canvas;
  const marker = graphicsOf(mi, 'Session')!.querySelector('[data-icon-key="parallel"]')!;
  expect(Number(marker.getAttribute('x')) + Number(marker.getAttribute('width')) / 2).toBeCloseTo(node(mi, 'Session').width / 2, 6);
  const bottom = node(mi, 'Lane_Model');
  expect(Number(graphicsOf(mi, 'Lane_Model')!.querySelector('rect')!.getAttribute('height')))
    .toBeLessThan(bottom.height);
});

const MARKED_POOL_YAML = `id: cohort
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
C:
  type: Collaboration
  participants:
    Pool_Subjects:
      name: Subjects
      participantMultiplicity:
        maximum: 4
      processRef: P
      bounds: 40 40 800 400
P:
  type: Process
  laneSets:
    LaneSet_P:
      lanes:
        Lane_Screen:
          name: Screen
          fill: "#e8eef5"
          flowNodeRef:
            - S0
          bounds: 70 40 770 400
  flowElements:
    S0:
      type: StartEvent
      bounds: 200 140 36 36
`;

/** The same pool without its lane, so a pool that carries multiplicity alone draws the same marker. */
const BARE_POOL_YAML = MARKED_POOL_YAML.replace(/  laneSets:[\s\S]*?  flowElements:/, '  flowElements:');

test('a pool of several participant instances marks them at the foot of its title band, not under its lanes', async () => {
  // BPMN's participant multiplicity: N instances of the pool's process, marked as a parallel multi-instance
  // activity is. At the pool's bottom centre that marker would sit immediately under the bottom lane and read as
  // that lane's, and a filled lane, painted after the pool it divides, would cover it outright. The title band
  // is the pool's own and no lane reaches into it, so the marker goes at its foot, upright, under the name.
  const { canvas } = loadYaml(MARKED_POOL_YAML, ICONS);
  const pool = node(canvas, 'Pool_Subjects');
  const lane = node(canvas, 'Lane_Screen');
  const marker = graphicsOf(canvas, 'Pool_Subjects')!.querySelector('[data-icon-key="parallel"]')!;
  const band = graphicsOf(canvas, 'Lane_Screen')!.querySelector('rect')!;
  const markerY = Number(marker.getAttribute('y'));
  // Centred across the title band, at its foot, inside the pool, with the count under the bars.
  expect(Number(marker.getAttribute('x')) + Number(marker.getAttribute('width')) / 2).toBeCloseTo(PARTICIPANT_BAND / 2, 6);
  expect(markerY + Number(marker.getAttribute('height'))).toBeLessThan(pool.height);
  expect(markerY).toBeGreaterThan(pool.height - 45);
  const count = textAt(canvas, 'Pool_Subjects', '×4');
  expect(Number(count.getAttribute('x'))).toBeCloseTo(PARTICIPANT_BAND / 2, 6);
  expect(Number(count.getAttribute('y')), 'the maximum reads below the bars').toBeGreaterThan(markerY + Number(marker.getAttribute('height')));
  expect(Number(count.getAttribute('y'))).toBeLessThan(pool.height);
  expect(count.getAttribute('fill')).toBe(INK.text);
  // The lane is filled and drawn after the pool, yet it starts right of the band and fills its own full height.
  expect(band.getAttribute('fill')).toBe('#e8eef5');
  expect(lane.x).toBeGreaterThanOrEqual(pool.x + PARTICIPANT_BAND);
  expect(lane.y + lane.height).toBe(pool.y + pool.height);
  expect(Number(band.getAttribute('height'))).toBe(lane.height);
  // The rotated name is centred in what is left of the band, above the marker.
  expect(Number(textAt(canvas, 'Pool_Subjects', 'Subjects').getAttribute('y'))).toBeLessThan(markerY);
  // A pool without a multiplicity draws neither marker nor count; nor does a lane, which carries none of its own.
  const plain = loadYaml(MARKED_POOL_YAML.replace(/      participantMultiplicity:\n        maximum: 4\n/, ''), ICONS).canvas;
  expect(graphicsOf(plain, 'Pool_Subjects')!.querySelector('[data-icon-key="parallel"]')).toBeNull();
  expect(textsOf(plain, 'Pool_Subjects')).toEqual(['Subjects']);
  expect(graphicsOf(canvas, 'Lane_Screen')!.querySelector('[data-icon-key="parallel"]')).toBeNull();
});

test('a pool with multiplicity and no lanes marks it the same way, and a short band truncates the name instead', async () => {
  const bare = loadYaml(BARE_POOL_YAML, ICONS).canvas;
  expect(bare.study.get('Lane_Screen'), 'no lanes at all').toBeUndefined();
  const marker = graphicsOf(bare, 'Pool_Subjects')!.querySelector('[data-icon-key="parallel"]')!;
  expect(Number(marker.getAttribute('x')) + Number(marker.getAttribute('width')) / 2).toBeCloseTo(PARTICIPANT_BAND / 2, 6);
  // The bars sit a count's row higher than the band's foot, and the count fills that row.
  expect(Number(marker.getAttribute('y'))).toBe(node(bare, 'Pool_Subjects').height - 22 - LINE_HEIGHT);
  expect(textsOf(bare, 'Pool_Subjects')).toContain('×4');
  // Too short for both: the marker and its count keep their place and the name takes what the band has left.
  const short = loadYaml(BARE_POOL_YAML
    .replace('bounds: 40 40 800 400', 'bounds: 40 40 800 90')
    .replace('name: Subjects', 'name: Subjects randomised to the cautious arm'), ICONS).canvas;
  expect(Number(graphicsOf(short, 'Pool_Subjects')!.querySelector('[data-icon-key="parallel"]')!.getAttribute('y'))).toBe(90 - 22 - LINE_HEIGHT);
  const texts = textsOf(short, 'Pool_Subjects');
  expect(texts).toContain('×4');
  expect(texts.find((t) => t !== '×4')).toMatch(/…$/);
});

// --- links the file does not hold --------------------------------------------------

/** The links a view or a picture draws that the file does not hold, as `source -> target`, in a sorted list. */
function linksIn(drawing: ParentNode | string): string[] {
  const links = typeof drawing === 'string'
    ? [...drawing.matchAll(/class="sf-implied" data-source="([^"]+)" data-target="([^"]+)"/g)].map(([, from, to]) => [from, to])
    : [...drawing.querySelectorAll('.sf-implied')].map((g) => [g.getAttribute('data-source'), g.getAttribute('data-target')]);
  return links.map(([from, to]) => `${from} -> ${to}`).sort();
}

/** The line of the link from `from` to `to`, as the view draws it. */
function linkLine(canvas: Canvas, from: string, to: string): SVGPathElement {
  const line = svgOf(canvas).querySelector(`.sf-implied[data-source="${from}"][data-target="${to}"] > path`);
  if (!line) throw new Error(`no link ${from} -> ${to} (the view draws ${JSON.stringify(linksIn(svgOf(canvas)))})`);
  return line as SVGPathElement;
}

/**
 * Settings at the process, read by both steps of a battery drawn closed, and the trials one of them writes. The view
 * draws neither step, so it draws their associations to the battery: one in, however many steps read, and one out.
 */
const CLOSED_YAML = `id: Defs_Closed
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_Closed:
  type: Process
  flowElements:
    Settings:
      type: studyflow:Parameters
      name: Settings
      bounds: 100 60 36 50
    Trials:
      type: DataStoreReference
      name: Trials
      bounds: 400 60 50 50
    Battery:
      type: SubProcess
      name: Battery
      flowElements:
        First:
          type: Task
          name: First
          dataInputAssociations:
            First_Reads:
              sourceRef:
                - Settings
          bounds: 230 400 100 80
        Second:
          type: Task
          name: Second
          dataInputAssociations:
            Second_Reads:
              sourceRef:
                - Settings
          dataOutputAssociations:
            Second_Writes:
              targetRef: Trials
          bounds: 400 400 100 80
      bounds: 200 200 100 80
      isExpanded: false
`;

/** A pool drawn closed beside one drawn open: BPMN's black box, a strip with the name across it. */
const CLOSED_POOL_YAML = `id: Defs_Closed
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
C:
  type: Collaboration
  participants:
    Pool_Session:
      name: Session
      processRef: P
      bounds: 40 40 600 200
    Model:
      name: Model
      participantMultiplicity:
        maximum: 3
      bounds: 40 280 600 60
      isExpanded: false
P:
  type: Process
`;

test('a pool drawn closed is a black box: its frame alone, no title band, the name across the middle, the multiplicity at the foot', () => {
  const { canvas } = loadYaml(CLOSED_POOL_YAML);
  expect(graphicsOf(canvas, 'Pool_Session')!.querySelector('line'), 'an open pool draws the band its name runs up').not.toBeNull();
  expect(graphicsOf(canvas, 'Model')!.querySelector('line'), 'a closed one has no band').toBeNull();
  const name = textAt(canvas, 'Model', 'Model');
  expect(name.getAttribute('transform'), 'the name is not turned up a band').toBeNull();
  expect(Number(name.getAttribute('x'))).toBeCloseTo(node(canvas, 'Model').width / 2, 6);
  expect(name.getAttribute('text-anchor')).toBe('middle');
  expect(textsOf(canvas, 'Model')).toContain('×3');
  // Nothing goes in: a closed pool is hit as a whole, and a step dropped on it is refused.
  expect(hitAt(canvas, { x: 340, y: 310 })?.id).toBe('Model');
  expect(canvas.study.add({ type: 'bpmn:Task', at: { x: 340, y: 310 } })).toMatchObject({ ok: false, reason: "a bpmn:Task cannot go into 'Model'" });
});

test('an association to a step inside a closed sub-process is drawn to the sub-process, once each way, while it is closed', async () => {
  const { canvas } = loadYaml(CLOSED_YAML);
  const drawn = ['Battery -> Trials', 'Settings -> Battery'];
  expect(linksIn(svgOf(canvas))).toEqual(drawn);
  expect(linksIn(pictureOf(canvas.study)), 'a picture draws them too').toEqual(drawn);
  // Nothing the study holds: its flows are the file's, and the pointer finds nothing on a link.
  expect(canvas.study.list({ kind: 'edge' }).map(({ id }) => id).sort()).toEqual(['First_Reads', 'Second_Reads', 'Second_Writes']);
  const [from, to] = linkLine(canvas, 'Settings', 'Battery').getAttribute('data-waypoints')!.split(' ').map((point) => point.split(',').map(Number));
  expect(hitAt(canvas, { x: (from[0] + to[0]) / 2, y: (from[1] + to[1]) / 2 })).toBeUndefined();
  const look = (line: Element): (string | null)[] => ['stroke', 'stroke-dasharray', 'marker-end'].map((name) => line.getAttribute(name));
  const linked = { in: look(linkLine(canvas, 'Settings', 'Battery')), out: look(linkLine(canvas, 'Battery', 'Trials')) };

  // Open, the battery draws its steps and their own associations, in the look the links had; closed, the links again.
  canvas.study.expand({ id: 'Battery' });
  expect(linksIn(svgOf(canvas))).toEqual([]);
  const line = (id: string): Element => graphicsOf(canvas, id)!.querySelector('.sf-connection-line')!;
  expect(graphicsOf(canvas, 'First_Reads')!.getAttribute('display')).toBeNull();
  expect(look(line('First_Reads'))).toEqual(linked.in);
  expect(look(line('Second_Writes'))).toEqual(linked.out);
  canvas.study.collapse({ id: 'Battery' });
  expect(linksIn(svgOf(canvas))).toEqual(drawn);
  // Drilled into the battery, the view draws the steps and not the settings: nothing stands in for anything.
  canvas.setScope('Battery');
  expect(linksIn(svgOf(canvas))).toEqual([]);
});

/** A dataset and the schema its `schema` names, side by side. */
const SCHEMA_YAML = `id: Defs_Schema
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_Schema:
  type: Process
  flowElements:
    Trials:
      type: studyflow:Dataset
      name: Trials
      schema: Trial_Schema
      bounds: 100 100 50 50
    Trial_Schema:
      type: studyflow:Schema
      name: Trial schema
      bounds: 200 100 36 50
`;

test('a dataset is joined to the schema it names by one dotted line that points nowhere', async () => {
  const { canvas } = loadYaml(SCHEMA_YAML);
  expect(linksIn(svgOf(canvas))).toEqual(['Trials -> Trial_Schema']);
  const line = linkLine(canvas, 'Trials', 'Trial_Schema');
  expect(line.getAttribute('stroke-dasharray')).toBe(edgeDashArray(BPMN.Association));
  expect(line.getAttribute('marker-end')).toBeNull();
  // Straight across the gap, as a link with no route of its own is drawn.
  expect(line.getAttribute('data-waypoints')).toBe('150,125 200,125');
});
