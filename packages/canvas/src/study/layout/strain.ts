/**
 * How much a drawing strains its reader, which the mixed format weighs its ways by (`index.ts`): where flows run
 * through shapes or cross, where they bend and run long, and where the whole is larger than a page, so that it must be
 * shrunk to be seen. The weights are a judgment, in the order they matter.
 */

import { isContainerNode } from '@canvas/study/hit.ts';
import type { Bounds, Point, Scene, SceneEdge, SceneElement, SceneNode } from '@canvas/study/scene.ts';
import { boundsOf, hostOf, planeOf } from '@canvas/study/tree.ts';

/** The page a drawing is read on at full size: a line of a wrapped flow is no longer, and a larger drawing is shrunk to fit. */
export const PAGE = { width: 1600, height: 1000 } as const;

const THROUGH = 50;
const CROSSING = 10;
const BEND = 2;
/** A strain of 1 for each of these many units of flow. */
const LENGTH = 200;
const SHRINK = 300;

/** How much the drawing of what `laid` picks strains its reader: less reads better. */
export function strainOf(scene: Scene, laid: (element: SceneElement) => boolean): number {
  const elements = [...scene.elementsById.values()].filter(laid);
  const flows = elements.filter((element): element is SceneEdge => element.kind === 'edge' && element.waypoints.length > 1);
  const shapes = elements.filter((element): element is SceneNode => element.kind === 'node' && !isContainerNode(element));
  const runs = flows.map((flow) => flow.waypoints.slice(1).map((to, i) => [flow.waypoints[i], to] as const));

  let strain = 0;
  flows.forEach((flow, i) => {
    strain += BEND * (flow.waypoints.length - 2) + runs[i].reduce((sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0) / LENGTH;
    // A shape a flow joins, or one that sits on such a shape, is not in its way.
    const joined = (shape: SceneNode): boolean => [flow.source, flow.target].some((end) => end === shape || (!!end && (hostOf(scene, end) === shape || hostOf(scene, shape) === end)));
    strain += THROUGH * shapes.filter((shape) => planeOf(shape) === planeOf(flow) && !joined(shape) && runs[i].some(([a, b]) => runsThrough(a, b, shape))).length;
    for (let j = i + 1; j < flows.length; j += 1) {
      if (planeOf(flows[j]) !== planeOf(flow)) continue;
      for (const [a, b] of runs[i]) for (const [c, d] of runs[j]) if (cross(a, b, c, d)) strain += CROSSING;
    }
  });
  const whole = boundsOf(elements.filter((element) => element.kind === 'node' && !planeOf(element)));
  const shrink = whole ? Math.max(1, whole.width / PAGE.width, whole.height / PAGE.height) : 1;
  return strain + SHRINK * (shrink - 1);
}

/** Whether two runs cross, one passing over the other. */
function cross(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point): number => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/** Whether a run passes through the inside of a box. */
function runsThrough(a: Point, b: Point, box: Bounds): boolean {
  const [left, top, right, bottom] = [box.x + 2, box.y + 2, box.x + box.width - 2, box.y + box.height - 2];
  if (right <= left || bottom <= top) return false;
  const inside = (p: Point): boolean => p.x > left && p.x < right && p.y > top && p.y < bottom;
  const corners: Point[] = [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
  return inside(a) || inside(b) || corners.some((corner, i) => cross(a, b, corner, corners[(i + 1) % 4]));
}
