/** Which way a flow runs on the page: across it, or down it. */

import { BPMN } from '@core/constants.ts';
import { centerOf } from '@core/document/outline.ts';

import { flowGraph } from '@canvas/study/layout/graph.ts';
import { boundaryEvents, flowShapes } from '@canvas/study/layout/holdings.ts';
import { layersOf } from '@canvas/study/layout/layers.ts';
import type { Point, Scene } from '@canvas/study/scene.ts';

/** Whether the study has pools or lanes: with no format asked for, its flow is laid out across the page. */
export function runsAcross(scene: Scene): boolean {
  return [...scene.elementsById.values()].some((element) => element.kind === 'node' && (element.type === BPMN.Participant || element.type === BPMN.Lane));
}

/** Whether the root's flow runs down the page: its last layer sits further below its first than beside it. */
export function drawnDown(scene: Scene): boolean {
  const shapes = flowShapes(scene.rootElement);
  const flow = flowGraph(shapes, boundaryEvents(scene.rootElement));
  const joined = shapes.filter((shape) => flow.after.get(shape)!.length > 0 || flow.before.get(shape)!.length > 0);
  const layer = layersOf(joined, flow, () => 0, () => 0);
  const middleOf = (l: number): Point => {
    const points = joined.filter((shape) => layer.get(shape) === l).map(centerOf);
    return { x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length };
  };
  const last = Math.max(0, ...layer.values());
  if (last === 0) return false;
  const first = middleOf(Math.min(...layer.values()));
  const end = middleOf(last);
  return Math.abs(end.y - first.y) > Math.abs(end.x - first.x);
}
