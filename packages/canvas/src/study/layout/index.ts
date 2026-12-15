/** Pure geometry: writes boxes and routes and returns what moved, for the study to commit; the README describes the formats. */

import { BPMN } from '@core/constants.ts';
import { cropWaypoints } from '@core/document/outline.ts';

import { drawnDown, runsAcross } from '@canvas/study/layout/direction.ts';
import { layoutFlow, type FlowOptions } from '@canvas/study/layout/flow.ts';
import { follow, pinnedCaptions } from '@canvas/study/layout/follow.ts';
import { boxOf, cornerOf, isNode, POOL_GAP, sameBox } from '@canvas/study/layout/geometry.ts';
import { inOrder, isArtifact } from '@canvas/study/layout/holdings.ts';
import type { LineReturn, Wrap } from '@canvas/study/layout/lines.ts';
import { PAGE, strainOf } from '@canvas/study/layout/strain.ts';
import { reaches, roomOf, turn, turned, type ReachOf } from '@canvas/study/layout/room.ts';
import { spreadEdges } from '@canvas/study/layout/spread.ts';
import { obstaclesIn } from '@canvas/study/hit.ts';
import { syncLabel } from '@canvas/study/labels.ts';
import { rerouteEdge } from '@canvas/study/orthogonal.ts';
import { defaultSizeFor } from '@canvas/study/prototype.ts';
import type { Bounds, Scene, SceneEdge, SceneElement, SceneNode } from '@canvas/study/scene.ts';
import { boundsOf, COLLAPSED_POOL_HEIGHT, isCollapsed, isDescendantOf, isExpanded, planeOf } from '@canvas/study/tree.ts';

/** Where a closed pool nothing places goes (an actor a band names): a pool's gap under everything, spanning the pools there. */
export function collapsedPoolBelow(scene: Scene): Bounds {
  const top = scene.rootElement.children.filter((child) => child.kind !== 'label');
  const all = boundsOf(top);
  const span = boundsOf(top.filter((child) => child.kind === 'node' && child.type === BPMN.Participant)) ?? all;
  const { width } = defaultSizeFor(BPMN.Participant);
  return {
    x: span?.x ?? 100,
    y: all ? all.y + all.height + POOL_GAP : 100,
    width: span ? Math.max(span.width, width) : width,
    height: COLLAPSED_POOL_HEIGHT,
  };
}

/** The formats a study is laid out in: its flow across the page, down it, or each part whichever way reads best. */
export type LayoutFormat = 'horizontal' | 'vertical' | 'mixed';

export interface LayoutOptions {
  /** Without one, as the drawing runs: down the page when it shows the flow so, with no pools or lanes; else across. */
  format?: LayoutFormat;
  /** Lay out only the planes of these closed containers. */
  planes?: readonly SceneNode[];
}

/** How many times the mixed format chooses its way again from its own drawing. */
const SETTLE_ROUNDS = 5;

/** How much less another way must strain the reader than the ways before it for the mixed format to keep it. */
const CLEARLY_LESS = 0.8;

/** Returns what moved, captions among it, for the caller to commit. */
export function autoLayout(scene: Scene, { format, planes }: LayoutOptions = {}): SceneElement[] {
  const laid = (element: SceneElement): boolean => !planes || planes.some((plane) => isDescendantOf(element, plane));
  if (format !== 'mixed') return layOut(scene, laid, planes, { turned: format ? format === 'vertical' : !runsAcross(scene) && drawnDown(scene) });
  // Across throughout is how a flow is read, so mixed keeps another way only where it strains the reader clearly less.
  const nested = [...scene.elementsById.values()].some((element) => element.kind === 'node' && laid(element) && isExpanded(element) && !isCollapsed(element)
    && element.type !== BPMN.Participant && element.type !== BPMN.Lane && element.children.some(isNode));
  const ways: FlowOptions[] = [false, true].flatMap((turned) => (nested ? [false, true] : [false]).map((cross) => ({ turned, cross })));
  const shown = (): string => JSON.stringify([...scene.elementsById.values()].filter((element) => element.kind !== 'label' && laid(element))
    .map((element) => (element.kind === 'edge' ? element.waypoints : [element.x, element.y, element.width, element.height])));
  const choose = (): FlowOptions => {
    const redraw = drawingOf(scene);
    const drawn = shown();
    const tried = ways.map((way) => {
      layOut(scene, laid, planes, way, PAGE.width);
      const found = { way, strain: strainOf(scene, laid), stays: shown() === drawn };
      redraw();
      return found;
    });
    // The way the drawing is already laid out stays, unless another strains the reader clearly less than it does.
    const standing = tried.find((one) => one.stays);
    if (standing) return tried.reduce((best, one) => (one.strain < CLEARLY_LESS * standing.strain && one.strain < best.strain ? one : best), standing).way;
    return tried.reduce((best, one) => (one.strain < CLEARLY_LESS * best.strain ? one : best)).way;
  };
  // Between two layouts the captions are put where a commit would put them, for the next to read.
  const settle = (way: FlowOptions): SceneElement[] => {
    const moved = layOut(scene, laid, planes, way, PAGE.width);
    for (const element of moved) if (element.kind !== 'label') syncLabel(scene, element);
    return moved;
  };
  let way = choose();
  let moved = settle(way);
  for (let round = 0; round < SETTLE_ROUNDS; round += 1) {
    const again = choose();
    if (again === way) break;
    way = again;
    moved = [...new Set([...moved, ...settle(way)])];
  }
  return moved;
}

/** `line` is the width a long flow wraps at. */
function layOut(scene: Scene, laid: (element: SceneElement) => boolean, planes: readonly SceneNode[] | undefined, way: FlowOptions, line?: number): SceneElement[] {
  const wrap: Wrap | undefined = line === undefined ? undefined : { width: line, returns: [] };
  const moved = placeShapes(scene, laid, planes, { ...way, wrap });
  // The way a flow carries on to its next line, as the page has it.
  const led = new Map((wrap?.returns ?? []).map(({ edge, turned, path }: LineReturn) => [edge, turned ? path.map(({ x, y }) => ({ x: y, y: x })) : path] as const));
  const flows = [...scene.elementsById.values()].filter((element): element is SceneEdge => element.kind === 'edge' && laid(element));
  for (const flow of flows) {
    // A flow that carries on along the next line goes the way the lines leave it; any other is the router's.
    const path = led.get(flow);
    if (path) flow.waypoints = cropWaypoints(path, flow.source, flow.target);
    else rerouteEdge(flow, { obstacles: obstaclesIn(scene, planeOf(flow)) });
  }
  for (const plane of new Set(flows.map(planeOf))) {
    const here = flows.filter((flow) => planeOf(flow) === plane);
    const spread = spreadEdges(here.map((flow) => ({ waypoints: flow.waypoints, source: flow.source, target: flow.target })));
    here.forEach((flow, i) => { flow.waypoints = spread[i]; });
  }
  return [...moved, ...flows];
}

/** A way to put the drawing back as it stands now, pinned flags included. */
function drawingOf(scene: Scene): () => void {
  const undo = [...scene.elementsById.values()].map((element) => {
    if (element.kind === 'edge') {
      const waypoints = element.waypoints.map((point) => ({ ...point }));
      return () => { element.waypoints = waypoints; };
    }
    const { x, y, width, height } = element;
    const pinned = element.kind === 'label' && element.pinned;
    return () => {
      Object.assign(element, { x, y, width, height });
      if (element.kind === 'label') element.pinned = pinned;
    };
  });
  return () => undo.forEach((put) => put());
}

/** Returns the shapes and pinned captions that moved. */
function placeShapes(scene: Scene, laid: (element: SceneElement) => boolean, planes: readonly SceneNode[] | undefined, way: FlowOptions): SceneElement[] {
  const down = !!way.turned;
  const nodes = [...scene.elementsById.values()].filter(isNode).filter(laid);
  const before = new Map(nodes.map((node) => [node, boxOf(node)] as const));
  const top = scene.rootElement.children.filter(isNode);
  // Pools in the order they stand: down the page where they are stacked, across it where they are drawn side by side.
  const pools = inOrder(top.filter((node) => node.type === BPMN.Participant));
  // Down the page: laid out across, on the shapes turned a quarter, and turned back.
  const onPage = reaches(scene, nodes);
  // A turned shape's size is read the way the page has it.
  const onTurned: ReachOf = (node, size = node) => turned(onPage(node, { width: size.height, height: size.width }));
  const reachWhen = (flowTurned: boolean): ReachOf => (flowTurned ? onTurned : onPage);
  const reach = reachWhen(down);
  const roomsOf = (shapes: readonly SceneNode[]): Bounds[] => shapes.filter((node) => !isArtifact(node.type)).map((node) => roomOf(node, reach(node)));
  if (down) nodes.forEach(turn);

  if (!planes) {
    const origin = cornerOf(roomsOf(top)) ?? { x: 100, y: 100 };
    layoutFlow(pools.length > 0 ? [...pools, scene.rootElement] : [scene.rootElement], reachWhen, way).place(origin.x, origin.y);
  }
  // A closed container's plane is drawn apart: laid out on its own, where it was.
  for (const node of [...(planes ?? []), ...nodes].filter(isCollapsed)) {
    const corner = cornerOf(roomsOf(node.children.filter(isNode)));
    if (corner) layoutFlow([node], reachWhen, way).place(corner.x, corner.y);
  }
  if (down) nodes.forEach(turn);

  follow(scene, nodes, before, onPage);
  return [...nodes.filter((node) => !sameBox(node, before.get(node)!)), ...pinnedCaptions(scene, before, laid)];
}
