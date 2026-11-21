/** The layout's columns: where each layer stands across, as wide as what stands in it. */

import { GAP_X } from '@canvas/study/layout/geometry.ts';
import type { Reach } from '@canvas/study/layout/room.ts';
import type { SceneNode } from '@canvas/study/scene.ts';

/** Where the layers of some shapes stand across, and how wide they are together. */
export interface Columns {
  width: number;
  /** A shape's middle, from the left of the contents: its layer's middle line, or the middle of the layers it spans. */
  centreX(shape: SceneNode): number;
}

/**
 * The layers of `members`: each one's middle line from the left of the contents, the layer as wide as its widest
 * one-layer shape and what goes with it; the last layer a wider shape spans is widened, when they fall short of it.
 */
export function columnsOf(
  members: readonly SceneNode[], layer: ReadonlyMap<SceneNode, number>, spanOf: (node: SceneNode) => number,
  roomWidth: (node: SceneNode) => number, reach: (node: SceneNode) => Reach,
): Columns {
  const layers = Math.max(0, ...members.map((shape) => layer.get(shape)! + spanOf(shape) + 1));
  const west = Array.from({ length: layers }, () => 0);
  const east = Array.from({ length: layers }, () => 0);
  for (const shape of members.filter((one) => spanOf(one) === 0)) {
    const l = layer.get(shape)!;
    const { left, right } = reach(shape);
    // Half the shape's own width, and what goes with it on each side.
    const half = (roomWidth(shape) - left - right) / 2;
    west[l] = Math.max(west[l], half + left);
    east[l] = Math.max(east[l], half + right);
  }
  const middle: number[] = [];
  let across = 0;
  const lineUp = (): void => {
    across = 0;
    for (let l = 0; l < layers; l += 1) {
      middle[l] = across + west[l];
      across = middle[l] + east[l] + GAP_X;
    }
  };
  lineUp();
  const reachOver = (shape: SceneNode): { from: number; to: number } => {
    const first = layer.get(shape)!;
    const end = first + spanOf(shape);
    return { from: middle[first] - west[first], to: middle[end] + east[end] };
  };
  for (const shape of members.filter((wide) => spanOf(wide) > 0).sort((p, q) => layer.get(p)! + spanOf(p) - layer.get(q)! - spanOf(q))) {
    const { from, to } = reachOver(shape);
    if (to - from >= roomWidth(shape)) continue;
    east[layer.get(shape)! + spanOf(shape)] += roomWidth(shape) - (to - from);
    lineUp();
  }
  return {
    width: layers > 0 ? across - GAP_X : 0,
    centreX(shape) {
      if (spanOf(shape) === 0) return middle[layer.get(shape)!];
      const { from, to } = reachOver(shape);
      return (from + to) / 2 + (reach(shape).left - reach(shape).right) / 2;
    },
  };
}
