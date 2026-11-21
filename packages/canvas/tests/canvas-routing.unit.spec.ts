import { expect, test } from '@playwright/test';

import { centerOf, containsPoint, cropPoint, outlinePoint } from '@core/document/outline.ts';
import type { CroppableShape } from '@core/document/outline.ts';
import {
  isOrthogonal,
  isStraightRouted,
  orthogonalize,
  route,
  routeCenters,
  routeFor,
  straightRoute,
} from '@canvas/study/orthogonal.ts';
import type { Point } from '@canvas/study/scene.ts';

import { centre, click, dragBy, edge, loadYaml, node, sceneOf, type Loaded } from './canvasHarness';

/**
 * Routing and docking. `route()` draws an orthogonal path of at most five points
 * between two shapes and crops each end onto the silhouette the renderer draws: a
 * circle for an event, a diamond for a gateway, a page or a cylinder for data, a
 * rectangle for the rest, never the centre and never outside. The geometry takes plain
 * bounds (`SceneNode` satisfies them), so most of this needs no document.
 */

// --- shape fixtures ----------------------------------------------------------

/** A 100×80 task. */
function task(x: number, y: number): CroppableShape {
  return { x, y, width: 100, height: 80, type: 'bpmn:Task' };
}

/** A 36×36 event: the circle whose crop radius must come out as 18. */
function event(x: number, y: number, type = 'bpmn:StartEvent'): CroppableShape {
  return { x, y, width: 36, height: 36, type };
}

/** A 50×50 gateway diamond. */
function gateway(x: number, y: number): CroppableShape {
  return { x, y, width: 50, height: 50, type: 'bpmn:ExclusiveGateway' };
}

const EPS = 1e-6;

// --- geometry assertions -----------------------------------------------------

/**
 * `point` sits exactly on `shape`'s outline: inside (or on) it, but a nudge further
 * along the outward ray leaves it. Works for every convex silhouette the cropper
 * knows, so it is the one assertion used for circle, diamond, rect and data shapes.
 */
function expectOnOutline(shape: CroppableShape, point: Point): void {
  const centre = centerOf(shape);
  expect(containsPoint(shape, point)).toBe(true);
  const dx = point.x - centre.x;
  const dy = point.y - centre.y;
  const len = Math.hypot(dx, dy);
  expect(len).toBeGreaterThan(EPS); // not the centre
  const out = { x: point.x + (dx / len) * 0.5, y: point.y + (dy / len) * 0.5 };
  expect(containsPoint(shape, out)).toBe(false);
}

// --- cropping ----------------------------------------------------------------

test('cropPoint docks on the silhouette, where the walk from the centre toward the other end leaves it', () => {
  const circle = event(100, 100); // centre (118, 118), r = 18
  const diamond = gateway(200, 200); // centre (225, 225)
  const page: CroppableShape = { x: 0, y: 0, width: 36, height: 50, type: 'bpmn:DataObjectReference' };
  const store: CroppableShape = { x: 0, y: 0, width: 50, height: 50, type: 'bpmn:DataStoreReference' };
  const CASES: [label: string, shape: CroppableShape, towards: Point, dock: Point | undefined][] = [
    ['a task, facing right: its right edge', task(200, 100), { x: 500, y: 140 }, { x: 300, y: 140 }],
    ['a task, facing up: its top edge', task(200, 100), { x: 250, y: -50 }, { x: 250, y: 100 }],
    ['an event, level: the rightmost point of the circle', circle, { x: 400, y: 118 }, { x: 136, y: 118 }],
    ['an event, diagonally: on the circle, inside the box', circle, { x: 400, y: 400 }, { x: 118 + 18 / Math.SQRT2, y: 118 + 18 / Math.SQRT2 }],
    ['a gateway, level: the tip of the diamond', diamond, { x: 600, y: 225 }, { x: 250, y: 225 }],
    ['a gateway, diagonally: on the diamond, inside the box', diamond, { x: 600, y: 600 }, { x: 237.5, y: 237.5 }],
    ['the same box as a task, diagonally: its corner', { ...diamond, type: 'bpmn:Task' }, { x: 600, y: 600 }, { x: 250, y: 250 }],
    ['a data object, straight up: the flat part of the top edge', page, { x: 18, y: -100 }, { x: 18, y: 0 }],
    // The folded corner is cut off: the dock is on the outline (checked below) but on
    // neither the top nor the right edge, so it is on the fold, whatever its depth.
    ['a data object, toward its folded corner: the fold', page, { x: 200, y: -200 }, undefined],
    ['a data store, sideways: the straight flank', store, { x: 200, y: 25 }, { x: 50, y: 25 }],
    ['a data store, straight up: the top of the lid', store, { x: 25, y: -200 }, { x: 25, y: 0 }],
  ];
  for (const [label, shape, towards, dock] of CASES) {
    const at = cropPoint(shape, towards);
    if (dock) {
      expect(at.x, label).toBeCloseTo(dock.x, 3);
      expect(at.y, label).toBeCloseTo(dock.y, 3);
    } else {
      expect(at.y, label).toBeGreaterThan(shape.y + EPS);
      expect(at.x, label).toBeLessThan(shape.x + shape.width - EPS);
    }
    expectOnOutline(shape, at);
  }
  // An anchor outside the shape is no place to walk from: cropPoint falls back to the centre.
  expect(outlinePoint(circle, { x: 400, y: 400 }, { x: 500, y: 400 })).toBeUndefined();
  expect(cropPoint(circle, { x: 500, y: 118 }, { x: 400, y: 400 })).toEqual({ x: 136, y: 118 });
});

// --- routing -----------------------------------------------------------------

/** `points` to three decimals, so a path docked on a circle compares as literals. */
const rounded = (points: readonly Point[]): Point[] =>
  points.map((p) => ({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 }));

test('route: an orthogonal path of at most five points, docked on both outlines', () => {
  const loop = task(100, 100);
  const circle = event(200, 200, 'bpmn:IntermediateThrowEvent');
  const CASES: [label: string, source: CroppableShape, target: CroppableShape, path?: Point[]][] = [
    ['a level neighbour: one straight run, half way between the centres', event(100, 100), task(200, 80), [{ x: 135.972, y: 119 }, { x: 200, y: 119 }]],
    ['aligned side by side: straight through both centres', task(0, 100), task(300, 100), [{ x: 100, y: 140 }, { x: 300, y: 140 }]],
    ['aligned one above the other', task(0, 0), task(0, 200), [{ x: 50, y: 80 }, { x: 50, y: 200 }]],
    ['side by side, off-centre: a Z whose jog sits in the gap', task(0, 0), task(200, 60), [{ x: 100, y: 40 }, { x: 150, y: 40 }, { x: 150, y: 100 }, { x: 200, y: 100 }]],
    ['over a box much wider, off its middle: straight down from the narrower one', task(200, 0), { x: 0, y: 200, width: 400, height: 60, type: 'bpmn:Participant' }, [{ x: 250, y: 80 }, { x: 250, y: 200 }]],
    ['beside a box much taller, off its middle: straight across from the shorter one', event(0, 120), { x: 200, y: 0, width: 300, height: 300, type: 'bpmn:SubProcess' }, [{ x: 36, y: 138 }, { x: 200, y: 138 }]],
    ['diagonal, wider than tall: one elbow, leaving sideways', task(0, 0), task(400, 300), [{ x: 100, y: 40 }, { x: 450, y: 40 }, { x: 450, y: 300 }]],
    ['diagonal, taller than wide: the elbow flips', task(0, 0), task(150, 400), [{ x: 50, y: 80 }, { x: 50, y: 440 }, { x: 150, y: 440 }]],
    ['overlapping: through a lane clear of both', task(0, 0), task(60, 30), [{ x: 50, y: 80 }, { x: 50, y: 130 }, { x: 110, y: 130 }, { x: 110, y: 110 }]],
    ['to itself: out of the right flank, back into the top', loop, loop],
    // Every relative placement, from a circle.
    ['to a task on the right', circle, task(400, 190)],
    ['to a task on the left', circle, task(0, 190)],
    ['to a task below', circle, task(170, 400)],
    ['to a task above', circle, task(170, 0)],
    ['to a task down-right', circle, task(400, 400)],
    ['to a task down-left', circle, task(0, 400)],
    ['to a task up-right', circle, task(400, 0)],
    ['to a task up-left', circle, task(0, 0)],
    ['to an overlapping gateway', circle, gateway(230, 230)],
    ['to a gateway diagonally', circle, gateway(400, 400)],
  ];
  for (const [label, source, target, path] of CASES) {
    const points = route(source, target);
    if (path) expect(rounded(points), label).toEqual(path);
    expect(isOrthogonal(points), label).toBe(true);
    expect(points.length, label).toBeLessThanOrEqual(5);
    expectOnOutline(source, points[0]);
    expectOnOutline(target, points[points.length - 1]);
  }
  // The self-loop: five points, leaving the right flank, turning clear of the box, coming back in through the top.
  const around = route(loop, loop);
  expect(around).toHaveLength(5);
  expect(around[0].x).toBeCloseTo(loop.x + loop.width, 6);
  expect(around[1].x).toBeGreaterThan(loop.x + loop.width);
  expect(around[2].y).toBeLessThan(loop.y);
  expect(around[4].y).toBeCloseTo(loop.y, 6);
});

// --- on the canvas --------------------------------------------------------------

const FIXTURE_YAML = `id: Defs_1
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

function load(): Loaded {
  return loadYaml(FIXTURE_YAML);
}

test('rerouting twice commits nothing the second time', async () => {
  const { canvas } = load();
  const scene = sceneOf(canvas);
  const kinked = edge(canvas, 'Flow_1');
  const before = scene.revision;
  const reroute = (): string[] => ['Flow_1', 'Flow_2'].flatMap((id) => canvas.study.reroute({ id }).changed);

  // Both flows are rewritten from their ends: the hand-drawn kink goes, the off-level run is levelled.
  expect(reroute()).toEqual(['Flow_1', 'Flow_2']);
  expect(kinked.waypoints).toHaveLength(2);
  expect(scene.revision).toBeGreaterThan(before);

  // Routed already: nothing changes, and the revision holds still.
  const routed = scene.revision;
  expect(reroute()).toEqual([]);
  expect(scene.revision).toBe(routed);
});

test('moving a shape draws a route the router drew afresh, and leaves a route bent by hand bent', () => {
  const { study } = loadYaml(`id: Defs_Moves
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_1:
  type: Process
  flowElements:
    A:
      type: Task
      bounds: 100 100 100 80
    B:
      type: Task
      bounds: 300 300 100 80
    C:
      type: Task
      bounds: 100 500 100 80
    D:
      type: Task
      bounds: 300 700 100 80
`).canvas;
  study.connect({ from: 'A', to: 'B', id: 'Routed' });
  study.connect({ from: 'C', to: 'D', id: 'Bent' });
  const bend = [{ x: 250, y: 540 }, { x: 250, y: 620 }, { x: 350, y: 620 }];
  study.reroute({ id: 'Bent', waypoints: [{ x: 200, y: 540 }, ...bend, { x: 350, y: 700 }] });

  study.move({ ids: ['A', 'C'], by: { x: 0, y: 60 } });
  // The router's route follows the move: asked again, the router has nothing to change.
  expect(study.reroute({ id: 'Routed' }).changed).toEqual([]);
  // The bent route keeps its bends: the joint next to the moved end slides to keep that run square, the rest stay.
  const [, first, ...rest] = study.get('Bent')!.waypoints!;
  expect(first.x).toBe(bend[0].x);
  expect(rest.slice(0, -1)).toEqual(bend.slice(1));
});

test('an edge docks on what its own plane shows, whichever container the view is drilled into', () => {
  // The annotation's link crosses into a collapsed sub-process: the root plane draws it docked on the container.
  const { canvas } = loadYaml(`id: Defs_Plane
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Process_1:
  type: Process
  flowElements:
    Sub_1:
      type: SubProcess
      bounds: 300 100 100 80
      isExpanded: false
      flowElements:
        Inner:
          type: Task
          bounds: 600 400 100 80
  artifacts:
    Note:
      type: TextAnnotation
      text: About the inner task
      bounds: 100 120 100 40
    Link:
      type: Association
      sourceRef: Note
      targetRef: Inner
      waypoint: 200,140 300,140
`);
  const sub = node(canvas, 'Sub_1');
  const inner = node(canvas, 'Inner');
  expect(canvas.setScope(sub.id)).toBe(true);
  click(canvas, centre(inner));
  dragBy(canvas, centre(inner), { x: centre(inner).x + 60, y: centre(inner).y + 40 });
  expect(inner.x).toBe(660);
  // Moving the task inside it leaves the link where the root plane draws it: on the container.
  expectOnOutline(sub, edge(canvas, 'Link').waypoints.at(-1)!);
});

// --- squaring a bent route ------------------------------------------------------

test('a bent route keeps its joints when an end is re-docked: a near-aligned run is squared by moving the joint', () => {
  // A move or an expand re-crops the dock of a route of more than two points and squares it
  // with `orthogonalize`: the joint moves onto the dock's line,
  // the dock holds, and no joint is added or dropped.
  expect(orthogonalize([{ x: 100, y: 100 }, { x: 200, y: 102 }, { x: 200, y: 300 }]))
    .toEqual([{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 300 }]);
});

test('a plain association is routed as ONE straight diagonal, cropped to both outlines', () => {
  const task: CroppableShape = { x: 0, y: 100, width: 100, height: 80, type: 'bpmn:Task' };
  const note: CroppableShape = { x: 200, y: 0, width: 100, height: 30, type: 'bpmn:TextAnnotation' };

  const points = routeFor('bpmn:Association', task, note);
  expect(points).toHaveLength(2);
  // The line runs centre to centre, with no elbow anywhere on it.
  expect(isOrthogonal(points)).toBe(false);
  // …and both ends sit on their silhouettes, as a routed edge's do.
  expect(containsPoint(task, points[0])).toBe(true);
  expect(containsPoint(note, points[1])).toBe(true);
  expect(points).toEqual(straightRoute(task, note));

  // Only the plain association is routed straight. A data association keeps
  // the orthogonal router, which is how every shipped example's DI already has them.
  expect(isStraightRouted('bpmn:Association')).toBe(true);
  expect(isStraightRouted('bpmn:DataOutputAssociation')).toBe(false);
  expect(isStraightRouted('bpmn:SequenceFlow')).toBe(false);
  expect(isOrthogonal(routeFor('bpmn:DataOutputAssociation', task, note))).toBe(true);
  expect(routeFor('bpmn:SequenceFlow', task, note)).toEqual(route(task, note));
});

/**
 * The router is no general obstacle-avoiding one: it picks among the path shapes it
 * already draws, preferring one that misses the boxes it is handed. A move hands it the
 * scene's shapes (`Canvas.routeObstacles`), so a flow re-routed under the pointer is
 * not drawn across the shape its element was dropped beside.
 */
test('an obstacle steers the route to a candidate that misses it', () => {
  const a: CroppableShape = { x: 0, y: 240, width: 100, height: 80, type: 'bpmn:Task' };
  const b: CroppableShape = { x: 400, y: 0, width: 100, height: 80, type: 'bpmn:Task' };
  const level: CroppableShape = { x: 400, y: 240, width: 100, height: 80, type: 'bpmn:Task' };
  const between = { x: 200, y: 240, width: 100, height: 80 };
  // Wider than tall, so the plain elbow leaves along y = 280.
  const plain = [{ x: 50, y: 280 }, { x: 450, y: 280 }, { x: 450, y: 40 }];
  const CASES: [label: string, path: Point[], expected: Point[]][] = [
    ['nothing in the way', routeCenters(a, b), plain],
    ['a box on the first leg: the elbow bends the other way', routeCenters(a, b, { obstacles: [between] }), [{ x: 50, y: 280 }, { x: 50, y: 40 }, { x: 450, y: 40 }]],
    // A straight run at y = 280 would cross it, so the path drops below all three boxes: checked after the table.
    // One scene-wide list serves every edge, so an edge's own shapes are in it.
    ['a box on an end, which is ignored', routeCenters(a, b, { obstacles: [{ x: 10, y: 250, width: 40, height: 40 }] }), plain],
    ['a box nothing crosses', routeCenters(a, b, { obstacles: [{ x: 900, y: 900, width: 100, height: 80 }] }), plain],
  ];
  for (const [label, path, expected] of CASES) expect(path, label).toEqual(expected);

  const lane = routeCenters(a, level, { obstacles: [between] });
  expect(lane.map((p) => p.x)).toEqual([50, 50, 450, 450]);
  expect(lane[0].y).toBe(280);
  expect(lane[3].y).toBe(280);
  expect(lane[1].y).toBe(lane[2].y);
  expect(lane[1].y).toBeGreaterThan(between.y + between.height);
});
