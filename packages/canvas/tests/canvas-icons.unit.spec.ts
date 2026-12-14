import { expect, test } from '@playwright/test';
import { JSDOM } from 'jsdom';

import { renderSvg, type Canvas, type IconDef } from '@canvas/index.ts';
import { canvasInternals } from '@canvas/Canvas.ts';
import { CHROME } from '@canvas/render/labels.ts';
import { LINE_HEIGHT } from '@canvas/study/text.ts';
import { INK } from '@canvas/view/theme.ts';
import { xmlToStudy } from '@core/document';
import { extensionTypeOf, type Element as StudyElement } from '@core/model/index';
import { metamodelOf } from '@core/model/packages';
import { fromModdleYaml } from '@core/notation/moddlePackage';

import { canvasOn, graphicsOf, loadYaml, node, pictureOf } from './canvasHarness';
import { loadSchemaModels } from '@tests/schemas';

/**
 * Icons as the renderer draws them. The host's `iconResolver` answers a key (a BPMN
 * local name, a marker, an iconify class) with a glyph body, an image, a class, or
 * `null` for "no glyph", and the renderer draws real SVG wherever the answer allows,
 * so an exported document paints without the app's stylesheet.
 */

type Resolver = (key: string, bo?: any) => IconDef | null | undefined;

/** One user task (its type icon is the top-left glyph), a looping task and a task with a checklist (marker glyphs). */
const YAML = `id: Defs_I
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_I:
  type: Process
  flowElements:
    Task_1:
      type: UserTask
      name: Ask
      bounds: 100 100 100 80
    Task_2:
      type: Task
      name: Repeat
      loopCharacteristics:
        type: StandardLoopCharacteristics
      bounds: 260 100 100 80
    Task_3:
      type: Task
      name: Report
      checklist: "- [ ] outcome reported"
      bounds: 420 100 100 80
`;

const GLYPH = '<path d="M4 4h16v16H4z" fill="currentColor"/>';
const GLYPH_DEF: IconDef = { content: GLYPH, viewBox: '0 0 24 24' };

function load(iconResolver?: Resolver): Canvas {
  return loadYaml(YAML, { iconResolver }).canvas;
}

/** The `<g>` the renderer drew for `id`. */
function graphics(canvas: Canvas, id: string): SVGGElement {
  const g = graphicsOf(canvas, id);
  if (!g) throw new Error(`no graphics for ${id}`);
  return g;
}

/** The icon keys drawn inside `id`'s `<g>`, in paint order. */
function iconKeys(canvas: Canvas, id: string): (string | null)[] {
  return [...graphics(canvas, id).querySelectorAll('[data-icon-key]')].map((el) => el.getAttribute('data-icon-key'));
}

test('the resolver\'s answer decides how a type glyph is drawn, and whether at all', async () => {
  // A `data:` image draws as an `<image>`, which runs no script whatever document it came in, painted in the ink by a
  // filter of the canvas's own.
  const href = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${GLYPH}</svg>`)}`;
  const CASES: [label: string, resolver: Resolver, drawn: string | null, exported?: string][] = [
    ['inline content: a nested <svg> with its paths', () => GLYPH_DEF, 'svg.sf-icon > path[d="M4 4h16v16H4z"]', 'M4 4h16v16H4z'],
    ['an image URL: an <image>, tinted', () => ({ href }), `g.sf-icon > image[href="${href}"][filter^="url(#sf-tint-"]`, `href="${href}"`],
    ['a class the stylesheet does not know: a foreignObject for the host to paint', () => ({ cssClass: 'iconify bi--person' }), 'foreignObject.icon-container > div[data-icon-class="iconify bi--person"]'],
    // `null` is the app's answer for a type BPMN draws no glyph for (a sub-process, a call activity).
    ['null: nothing', (key) => (key === 'loop' ? GLYPH_DEF : null), null],
  ];
  for (const [label, resolver, drawn, exported] of CASES) {
    const canvas = load(resolver);
    expect(iconKeys(canvas, 'Task_1'), label).toEqual(drawn ? ['UserTask'] : []);
    if (drawn) expect(graphics(canvas, 'Task_1').querySelector(drawn), label).not.toBeNull();
    if (exported) expect(pictureOf(canvas.study, { iconResolver: resolver }), label).toContain(exported);
    // The answer is per key: the loop marker, asked for separately, is drawn whatever the type's answer was.
    expect(iconKeys(canvas, 'Task_2'), label).toContain('loop');
  }
});

test('a marker glyph goes through the same resolver, stamped with its key, in the element\'s colour', async () => {
  const canvas = load(() => GLYPH_DEF);
  // A plain task draws the glyph the resolver names for `Task`, then its loop marker. The key is a
  // marker's identity: two markers can share their paths (parallel and sequential differ by a rotation).
  expect(iconKeys(canvas, 'Task_2')).toEqual(['Task', 'loop']);
  expect(iconKeys(canvas, 'Task_3')).toEqual(['Task', 'checklist']);
  const path = graphics(canvas, 'Task_2').querySelector('svg.sf-icon[data-icon-key="loop"] path')!;
  // Real geometry in the SVG namespace, with `currentColor` written as the muted ink, so a
  // document opened anywhere paints the glyph.
  expect(path.namespaceURI).toBe('http://www.w3.org/2000/svg');
  expect(path.getAttribute('fill')).toBe(INK.muted);
  expect(pictureOf(canvas.study, { iconResolver: () => GLYPH_DEF })).not.toContain('currentColor');
});

// --- a name among the glyphs -------------------------------------------------------

const NAMES_YAML = `id: Defs_N
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_N:
  type: Process
  flowElements:
    Bare:
      type: Task
      name: Rate the stimulus shown on the screen
      bounds: 0 0 110 80
    Short:
      type: UserTask
      name: Rate
      bounds: 0 100 110 80
    Beside:
      type: UserTask
      name: Rate the stimulus shown on the screen
      bounds: 0 200 110 80
    Marked:
      type: Task
      name: Rate
      loopCharacteristics:
        type: StandardLoopCharacteristics
      bounds: 0 300 110 80
    Wide:
      type: UserTask
      name: Stimulus shown on the screen and rated
      bounds: 0 400 110 80
    Aligned:
      type: UserTask
      name: Rate the stimulus shown on the screen
      font: left
      bounds: 0 500 110 80
    Tight:
      type: UserTask
      name: Accuracy per agent and condition
      loopCharacteristics:
        type: StandardLoopCharacteristics
      bounds: 0 600 120 84
`;

test('a name sits centred on its task, and goes under the glyph only when a line would run into it', async () => {
  const { canvas } = loadYaml(NAMES_YAML, { iconResolver: (key) => (key === 'Task' ? null : GLYPH_DEF) });
  const CASES: [id: string, under: boolean][] = [
    ['Bare', false],
    ['Short', false],
    ['Beside', false],
    ['Marked', false],
    ['Wide', true],
    ['Aligned', true],
  ];
  for (const [id, under] of CASES) {
    const lines = [...graphics(canvas, id).querySelectorAll('text')].map((text) => Number(text.getAttribute('y')));
    const first = lines[0] - LINE_HEIGHT / 2;
    const centre = (lines[0] + lines[lines.length - 1]) / 2;
    if (under) expect(first, id).toBeGreaterThanOrEqual(CHROME.head);
    else expect(centre, id).toBe(node(canvas, id).height / 2);
    // The editor opens on the name where it is drawn, so the text holds still.
    const { labelEditing } = canvasInternals(canvas);
    labelEditing.activate(node(canvas, id));
    const { bounds } = labelEditing.getSession()!;
    expect(bounds.y + bounds.height / 2 - node(canvas, id).y, id).toBe(centre);
    labelEditing.cancel();
  }
  // A line short enough to stand beside the glyph does, rather than the name being cut to fit under it.
  expect([...graphics(canvas, 'Tight').querySelectorAll('text')].map((text) => text.textContent).join(' ')).toBe('Accuracy per agent and condition');
});

test('a document that can measure a line sends a name under the glyph by its letters\' own widths, not their count', async () => {
  const { canvas } = loadYaml(NAMES_YAML, { iconResolver: (key) => (key === 'Task' ? null : GLYPH_DEF) });
  // A browser's document measures in the face itself. Here every letter is 10 wide: `Rate the`, eight letters the
  // average calls 48 wide and clear of the glyph, is 80, more than the 62 between the glyph and its mirror.
  const { window } = new JSDOM('<!doctype html><html><body></body></html>');
  Object.assign(window, { CanvasRenderingContext2D: class {} });
  window.HTMLCanvasElement.prototype.getContext = (() => ({ font: '', measureText: (text: string) => ({ width: text.length * 10 }) })) as never;
  const page = window.document as unknown as Document;
  page.body.innerHTML = renderSvg(canvas.study, { document: page, iconResolver: (key) => (key === 'Task' ? null : GLYPH_DEF) });
  const firstLineTop = (id: string): number => Number(page.querySelector(`[data-element-id="${id}"] text`)!.getAttribute('y')) - LINE_HEIGHT / 2;
  expect(firstLineTop('Beside'), 'a first line that would touch the glyph starts under its row').toBeGreaterThanOrEqual(CHROME.head);
  // `Rate`, 40 wide, still clears it and stays centred on the task.
  expect(firstLineTop('Short')).toBe((node(canvas, 'Short').height - LINE_HEIGHT) / 2);
});

test('an activity too short for a line under its glyph stands its glyph, name and markers on one row', async () => {
  const { canvas } = loadYaml(`id: Defs_R
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_R:
  type: Process
  flowElements:
    Short:
      type: UserTask
      name: Rate the stimulus shown on the screen
      loopCharacteristics:
        type: StandardLoopCharacteristics
      bounds: 0 0 160 30
    Nameless:
      type: UserTask
      loopCharacteristics:
        type: StandardLoopCharacteristics
      bounds: 0 100 160 30
    Wrapped:
      type: UserTask
      name: Returns for session 2 (n=48)
      bounds: 0 200 145 40
`, { iconResolver: () => GLYPH_DEF });
  const y = (el: Element): number => Number(el.getAttribute('y'));
  const x = (el: Element): number => Number(el.getAttribute('x'));
  const g = graphics(canvas, 'Short');
  const [line, ...others] = [...g.querySelectorAll('text')];
  const icon = g.querySelector('[data-icon-key="UserTask"]')!;
  const marker = g.querySelector('[data-icon-key="loop"]')!;
  expect(others).toEqual([]);
  expect(y(line)).toBe(15);
  expect(y(icon) + 12).toBe(15);
  expect(y(marker) + 8).toBe(15);
  expect(line.getAttribute('text-anchor')).toBe('start');
  expect(x(line)).toBeGreaterThanOrEqual(x(icon) + 24);
  expect(x(marker)).toBeGreaterThan(x(line) + line.textContent!.length * 12 * 0.5);
  // The editor opens where the name stands, set the way it is drawn.
  const { labelEditing } = canvasInternals(canvas);
  labelEditing.activate(node(canvas, 'Short'));
  const { bounds } = labelEditing.getSession()!;
  expect([bounds.x, bounds.align]).toEqual([x(line), 'left']);
  labelEditing.cancel();
  // Beside the glyph, a name wraps by what its letters take: nothing here needs cutting.
  expect([...graphics(canvas, 'Wrapped').querySelectorAll('text')].map((text) => text.textContent).join(' ')).toBe('Returns for session 2 (n=48)');
  // With no name to stand beside, a marker stays at the foot's centre.
  expect(x(graphics(canvas, 'Nameless').querySelector('[data-icon-key="loop"]')!)).toBe((160 - 16) / 2);
});

// --- `meta.glyph` ----------------------------------------------------------------

/** A fixture schema: a task type whose `code` attribute is drawn over its icon. */
const GLYPH_SCHEMA = `
name: glyph
prefix: glyph
uri: http://example.org/schemas/glyph/v1
xml:
  tagAlias: lowerCase
types:
  - name: Step
    superClass:
      - bpmn:Task
    meta:
      glyph: code
    properties:
      - name: code
        isAttr: true
        type: String
`;

const GLYPH_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
    xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    xmlns:glyph="http://example.org/schemas/glyph/v1"
    id="Defs_S" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_S" isExecutable="false">
    <bpmn:task id="Short"><bpmn:extensionElements><glyph:step code="nb" /></bpmn:extensionElements></bpmn:task>
    <bpmn:task id="Long"><bpmn:extensionElements><glyph:step code="SART" /></bpmn:extensionElements></bpmn:task>
    <bpmn:task id="Unset"><bpmn:extensionElements><glyph:step /></bpmn:extensionElements></bpmn:task>
    <bpmn:task id="Plain" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diag_S">
    <bpmndi:BPMNPlane id="Plane_S" bpmnElement="Process_S">
      <bpmndi:BPMNShape id="Short_di" bpmnElement="Short"><dc:Bounds x="100" y="100" width="120" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Long_di" bpmnElement="Long"><dc:Bounds x="260" y="100" width="120" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Unset_di" bpmnElement="Unset"><dc:Bounds x="420" y="100" width="120" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Plain_di" bpmnElement="Plain"><dc:Bounds x="580" y="100" width="120" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

test('the attribute a type\'s `meta.glyph` names is drawn over its icon, upper-cased, smaller when long', async () => {
  // One icon for a family of types does not say which member a shape is (a battery of
  // assessments is a row of identical hexagons); the glyph does.
  const models = [...loadSchemaModels(), fromModdleYaml(GLYPH_SCHEMA, 'glyph.moddle.yaml')];
  const canvas = canvasOn(await xmlToStudy(GLYPH_XML, metamodelOf(models)), { iconResolver: () => GLYPH_DEF });
  const glyphOf = (id: string) => graphics(canvas, id).querySelector('text.sf-icon-text');

  expect(glyphOf('Short')?.textContent).toBe('NB');
  // Beside the type icon, not instead of it.
  expect(iconKeys(canvas, 'Short')).toEqual(['Task']);
  expect(glyphOf('Long')?.textContent).toBe('SART');
  // Smaller, so that its four letters, all of a width, take no more of the icon than two do.
  const fontSize = (id: string) => Number(glyphOf(id)!.getAttribute('font-size'));
  expect(4 * fontSize('Long')).toBeLessThanOrEqual(2 * fontSize('Short') + 1e-9);
  expect(glyphOf('Unset'), 'no value, no glyph').toBeNull();
  expect(glyphOf('Plain'), 'a type without meta.glyph').toBeNull();
});

// --- gateways, events, data ---------------------------------------------------------

/** An exclusive gateway plus an end event carrying an error definition. */
const GATEWAY_EVENT_YAML = `id: Defs_G
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_G:
  type: Process
  flowElements:
    Gateway_1:
      type: ExclusiveGateway
      bounds: 100 100 50 50
      isMarkerVisible: true
    End_1:
      type: EndEvent
      eventDefinitions:
        ErrorDef_1:
          type: ErrorEventDefinition
      bounds: 200 107 36 36
`;

test('a gateway draws the glyph the resolver names, else its own marker, never a placeholder', async () => {
  const named = loadYaml(GATEWAY_EVENT_YAML, { iconResolver: (key) => (key === 'ExclusiveGateway' ? GLYPH_DEF : undefined) });
  expect(iconKeys(named.canvas, 'Gateway_1')).toEqual(['ExclusiveGateway']);

  const own = loadYaml(GATEWAY_EVENT_YAML, {});
  expect(graphics(own.canvas, 'Gateway_1').querySelectorAll('path').length).toBeGreaterThan(0);
  expect(iconKeys(own.canvas, 'Gateway_1')).toEqual([]);
});

test('an event\'s centre takes its own type\'s glyph, else its definition\'s symbol, and a badge then moves to the rim', async () => {
  // `End_1` is an end event with an error definition.
  const CASES: [label: string, resolver: Resolver, centre: string[]][] = [
    ['the resolver knows the definition', (key) => (key === 'ErrorEventDefinition' ? GLYPH_DEF : undefined), ['ErrorEventDefinition']],
    ['it knows only the event type (a schema event type\'s icon)', (key) => (key === 'EndEvent' ? GLYPH_DEF : undefined), ['EndEvent']],
    ['it knows both: the type wins (a rest, not its timer)', () => GLYPH_DEF, ['EndEvent']],
    ['it knows neither: the circle stays bare', () => undefined, []],
  ];
  for (const [label, resolver, centre] of CASES) {
    const { canvas } = loadYaml(GATEWAY_EVENT_YAML, { iconResolver: resolver });
    expect(iconKeys(canvas, 'End_1'), label).toEqual(centre);
  }

  // An attribute badge (`studyflow:redirectTo`) takes a bare event's centre; with a symbol there it sits top-right.
  const redirecting = GATEWAY_EVENT_YAML.replace('type: EndEvent', 'type: EndEvent\n      redirectTo: https://example.org/done');
  const { canvas } = loadYaml(redirecting, { iconResolver: (key) => (key === 'EndEvent' ? undefined : GLYPH_DEF) });
  const g = graphics(canvas, 'End_1');
  // `^=`: an end event takes the filled `ErrorEventDefinition:end` variant when the host names one.
  const symbol = g.querySelector('svg.sf-icon[data-icon-key^="ErrorEventDefinition"]')!;
  const badge = g.querySelector('svg.sf-icon:not([data-icon-key^="ErrorEventDefinition"])')!;
  expect(badge, 'the badge is drawn beside the symbol').not.toBeNull();
  const at = (el: Element) => ({ x: Number(el.getAttribute('x')), y: Number(el.getAttribute('y')) });
  // The symbol sits inside the circle; the badge is up and to the right of it.
  const end = node(canvas, 'End_1');
  expect(at(symbol).x).toBeGreaterThan(0);
  expect(at(symbol).x).toBeLessThan(end.width / 2);
  expect(at(badge).x).toBeGreaterThan(at(symbol).x);
  expect(at(badge).y).toBeLessThan(at(symbol).y);
});

/**
 * Data glyphs (`renderer.drawDataIcons`): a data store draws the icon its dataset
 * format's literal declares, a typed data object its type's glyph, and a plain data
 * reference none (the shape is the notation).
 */
const DATA_YAML = `id: Defs_D
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_D:
  type: Process
  flowElements:
    Store_bids:
      type: DataStoreReference
      extensionElements:
        - type: eeg:BIDSDataset
      name: BIDS
      bounds: 100 100 50 50
    Store_psychds:
      type: DataStoreReference
      extensionElements:
        - type: studyflow:Dataset
          format: psych-ds
      name: Psych-DS
      bounds: 200 100 50 50
    Obj_table:
      type: DataObjectReference
      extensionElements:
        - type: studyflow:Table
      name: Table
      bounds: 300 100 36 50
    Obj_plain:
      type: DataObjectReference
      name: Plain
      bounds: 400 100 36 50
`;

/** Stands in for the modeler's resolver in the data cases: an image, a class and a typed element draw. */
function dataResolver(key: string, element?: StudyElement): IconDef | null | undefined {
  if (key.startsWith('data:image/')) return { href: key };
  if (key.startsWith('iconify ')) return GLYPH_DEF;
  if (extensionTypeOf(element)) return GLYPH_DEF;
  return null;
}

test('a data store draws its format\'s icon, a typed data object its type\'s, a plain one none', async () => {
  const { canvas } = loadYaml(DATA_YAML, { iconResolver: dataResolver });
  const CASES: [label: string, id: string, keys: unknown[]][] = [
    ['BIDS: the logotype its format embeds, as an image', 'Store_bids', [expect.stringMatching(/^data:image\/svg\+xml,/)]],
    ['Psych-DS: the class its format literal names', 'Store_psychds', [expect.stringMatching(/^iconify /)]],
    ['a table: its type glyph', 'Obj_table', ['DataObjectReference']],
    ['a plain data object', 'Obj_plain', []],
  ];
  for (const [label, id, keys] of CASES) expect(iconKeys(canvas, id), label).toEqual(keys);
  // An image keeps its own shape, so the wide logotype spans the store's body (50 wide, 4 in from each side), and is
  // painted in the store's ink, the muted one when the store has no colour of its own.
  const bids = graphics(canvas, 'Store_bids');
  expect(bids.querySelector('image')!.getAttribute('width')).toBe('42');
  expect(bids.querySelector('feFlood')!.getAttribute('flood-color')).toBe(INK.muted);
});
