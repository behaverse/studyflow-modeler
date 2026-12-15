/** Where flows cross, the flatter run hops the steeper with a semicircle, so a crossing never reads as a junction. */

import type { Point } from '@canvas/study/scene.ts';

export const EDGE_CORNER_RADIUS = 6;
/** How far a jump reaches to either side of its crossing, along the segment. */
const JUMP_RADIUS = 5;

/** A path's bounding box: two paths whose boxes do not meet cannot cross. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function extentOf(points: readonly Point[]): Box {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const { x, y } of points) {
    if (x < box.left) box.left = x;
    if (x > box.right) box.right = x;
    if (y < box.top) box.top = y;
    if (y > box.bottom) box.bottom = y;
  }
  return box;
}

export function boxesMeet(a: Box, b: Box): boolean {
  return a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;
}

/** `[from, to]`: distances along a segment from its first waypoint that one jump arc spans. */
export type Span = readonly [number, number];

/** Per segment `i` (waypoint `i` to `i + 1`); between two as flat, the edge drawn later jumps (over `below`, never `above`). */
export function lineJumps(
  waypoints: readonly Point[], below: readonly (readonly Point[])[], above: readonly (readonly Point[])[],
): Span[][] {
  return waypoints.slice(0, -1).map((a, i) => segmentJumps(a, waypoints[i + 1], below, above));
}

function segmentJumps(a: Point, b: Point, below: readonly (readonly Point[])[], above: readonly (readonly Point[])[]): Span[] {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const at: number[] = [];
  for (const [others, jumpsTies] of [[below, true], [above, false]] as const) {
    for (const other of others) {
      for (let j = 0; j < other.length - 1; j += 1) {
        const c = other[j];
        const d = other[j + 1];
        // Sign of |slope(cd)| - |slope(ab)|, cross-multiplied so a vertical has no infinite slope.
        const flatter = Math.abs(b.x - a.x) * Math.abs(d.y - c.y) - Math.abs(d.x - c.x) * Math.abs(b.y - a.y);
        if (flatter < 0 || (flatter === 0 && !jumpsTies)) continue;
        const t = crossingAt(a, b, c, d);
        if (t !== undefined) at.push(t * length);
      }
    }
  }
  // Crossings closer than a jump apart share one wider arc.
  const spans: [number, number][] = [];
  for (const distance of at.sort((p, q) => p - q)) {
    const last = spans[spans.length - 1];
    if (last && distance - JUMP_RADIUS <= last[1]) last[1] = distance + JUMP_RADIUS;
    else spans.push([distance - JUMP_RADIUS, distance + JUMP_RADIUS]);
  }
  // A jump keeps clear of the segment's ends, where a corner arc or an arrowhead already is.
  return spans.filter(([from, to]) => from >= EDGE_CORNER_RADIUS && to <= length - EDGE_CORNER_RADIUS);
}

/** Where `ab` crosses `cd` as a fraction of `ab`; `undefined` when they only touch at an end, or not at all. */
function crossingAt(a: Point, b: Point, c: Point, d: Point): number | undefined {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-9) return undefined;
  const qx = c.x - a.x;
  const qy = c.y - a.y;
  const t = (qx * sy - qy * sx) / denom;
  const u = (qx * ry - qy * rx) / denom;
  return t > 0 && t < 1 && u > 0 && u < 1 ? t : undefined;
}
