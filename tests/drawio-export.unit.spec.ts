import { expect, test } from '@playwright/test';

import { exportToDrawio } from '@modeler/features/drawio/drawio';

/** The BPMN -> draw.io mapping, over hand-built records and the elements behind them. */

type ShapeSpec = {
  id: string;
  type: string;
  bo?: Record<string, unknown>;
  parent?: string;
  expanded?: boolean;
};

/** A shape as the study lists it, and its element as the study model holds it. */
function shape({ id, type, bo = {}, parent, expanded }: ShapeSpec): any {
  return {
    id,
    kind: 'node',
    type,
    ...(parent ? { parent } : {}),
    bounds: { x: 100, y: 200, width: 100, height: 80 },
    ...(expanded === undefined ? {} : { expanded }),
    element: { type, id, ...bo },
  };
}

function flow(id: string, type: string, source: string, target: string): any {
  return {
    id,
    kind: 'edge',
    type,
    source,
    target,
    waypoints: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 90 }, { x: 100, y: 90 }],
    element: { type, id },
  };
}

/** The category values a group may name, which the study holds and does not draw. */
const CATEGORY_VALUES = new Map([['Enrolment_value', { type: 'bpmn:CategoryValue', id: 'Enrolment_value', value: 'Enrolment' }]]);

/** The study and the view as the export reads them: the view draws all but `hidden`. */
function fakeModeler(elements: any[], hidden: string[] = []): any {
  const byId = new Map(elements.map((element) => [element.id, element.element]));
  return {
    study: {
      root: { id: 'Study_1', kind: 'root', type: 'bpmn:Process', name: 'My study' },
      list: () => elements.map(({ element: _element, ...record }) => record),
      element: (id: string) => byId.get(id),
      model: { get: (id: string) => byId.get(id) ?? CATEGORY_VALUES.get(id) },
    },
    canvas: { draws: (id: string) => !hidden.includes(id) },
  };
}

function cellIds(xml: string): string[] {
  return [...xml.matchAll(/<mxCell id="([^"]+)"/g)].map((match) => match[1]).slice(2);
}

/** The attributes of one element (`tag`, or the mxCell `id` names), XML-decoded. */
function attributesOf(xml: string, tag: string, id?: string): Record<string, string> {
  const open = id ? new RegExp(`<${tag} id="${id}"([^>]*)>`) : new RegExp(`<${tag}([^>]*)>`);
  const match = xml.match(open);
  expect(match, `${tag}${id ? ` ${id}` : ''} is exported`).toBeTruthy();
  const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  return Object.fromEntries([...match![1].matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], decode(m[2])]));
}

/** The `<mxPoint>`s of one connection cell, in order. */
function bendsOf(xml: string, id: string): [number, number][] {
  const cell = xml.match(new RegExp(`<mxCell id="${id}"[\\s\\S]*?</mxCell>`))?.[0] ?? '';
  return [...cell.matchAll(/<mxPoint x="(-?\d+)" y="(-?\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

test.describe('draw.io export', () => {
  test('exports what the view shows, in an mxfile named after the diagram', () => {
    const pool = shape({ id: 'Pool', type: 'bpmn:Participant' });
    const lane = shape({ id: 'Lane', type: 'bpmn:Lane', parent: 'Pool' });
    const task = shape({ id: 'Task', type: 'bpmn:Task', parent: 'Lane' });
    const group = shape({ id: 'Group', type: 'bpmn:Group' });
    const collapsed = shape({ id: 'Sub', type: 'bpmn:SubProcess', expanded: false });

    // The order is deliberately scrambled: paint order must come from the ranking, not the study's order.
    const xml = exportToDrawio(fakeModeler([
      task, group, lane, pool, collapsed,
      shape({ id: 'Hidden', type: 'bpmn:Task', parent: 'Sub' }),
      flow('F1', 'bpmn:SequenceFlow', 'Task', 'Sub'),
    ], ['Hidden']));

    expect(xml).toMatch(/<mxfile\b/);
    expect(attributesOf(xml, 'diagram').name).toBe('My study');
    // draw.io's two root cells, which every exported cell hangs from.
    expect(xml).toMatch(/<mxCell id="0"\s*\/>/);
    expect(attributesOf(xml, 'mxCell', '1').parent).toBe('0');
    // Frames before what they frame, then the rest, then connections; nothing the view does not draw.
    expect(cellIds(xml)).toEqual(['Pool', 'Lane', 'Group', 'Sub', 'Task', 'F1']);
    const geometry = xml.match(/<mxCell id="Task"[\s\S]*?<mxGeometry([^>]*)>/)![1];
    expect(Object.fromEntries([...geometry.matchAll(/(\w+)="(\d+)"/g)].map((m) => [m[1], Number(m[2])])))
      .toEqual({ x: 100, y: 200, width: 100, height: 80 });
    // A connection carries its bends, not the endpoints on the shape borders.
    expect(attributesOf(xml, 'mxCell', 'F1')).toMatchObject({ edge: '1', parent: '1', source: 'Task', target: 'Sub' });
    expect(bendsOf(xml, 'F1')).toEqual([[50, 0], [50, 90]]);
    expect(xml).not.toContain('sourcePoint');
  });

  test('labels survive as HTML, and markup in a name stays text', () => {
    const xml = exportToDrawio(fakeModeler([
      shape({ id: 'T1', type: 'bpmn:Task', bo: { name: 'Trial 1\nRound "A" & B' } }),
      shape({ id: 'T2', type: 'bpmn:Task', bo: { name: 'a <b> c' } }),
      shape({ id: 'Note', type: 'bpmn:TextAnnotation', bo: { text: 'A free-form note.' } }),
      shape({ id: 'Grp', type: 'bpmn:Group', bo: { categoryValueRef: 'Enrolment_value' } }),
    ]));

    // A cell value is HTML inside an XML attribute: once XML-decoded, a line break is `<br>` and the name's own
    // markup and entities are still escaped, so draw.io renders them as text.
    expect(attributesOf(xml, 'mxCell', 'T1').value).toBe('Trial 1<br>Round &quot;A&quot; &amp; B');
    expect(attributesOf(xml, 'mxCell', 'T2').value).toBe('a &lt;b&gt; c');
    expect(attributesOf(xml, 'mxCell', 'Note').value).toBe('A free-form note.');
    expect(attributesOf(xml, 'mxCell', 'Grp').value).toBe('Enrolment');
  });
});
