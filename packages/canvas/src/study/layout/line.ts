/** Things side by side: along one line, none on another, or as a block that keeps its arrangement. */

import { GAP_X, GAP_Y, hull, overlaps } from '@canvas/study/layout/geometry.ts';
import { roomOf, type Reach } from '@canvas/study/layout/room.ts';
import type { Point, SceneNode } from '@canvas/study/scene.ts';

/**
 * Where things go along a line, in order, from `least` on, `gap` apart at least: each as near as it can be to where it
 * wants its middle, none on another. A run that crowds together stands as one block round the middle of what it wants.
 */
export function alongLine(items: readonly { want: number; size: number }[], gap = GAP_X, least = 0): number[] {
  // Runs of items standing edge to edge; `sum` is what each item would have the run start at, summed.
  const runs: { first: number; count: number; size: number; sum: number; at: number }[] = [];
  for (const [i, item] of items.entries()) {
    let run = { first: i, count: 1, size: item.size, sum: item.want - item.size / 2, at: 0 };
    run.at = Math.max(least, run.sum);
    for (let last = runs.at(-1); last && last.at + last.size + gap > run.at; last = runs.at(-1)) {
      runs.pop();
      const sum = last.sum + run.sum - run.count * (last.size + gap);
      const count = last.count + run.count;
      run = { first: last.first, count, size: last.size + gap + run.size, sum, at: Math.max(least, sum / count) };
    }
    runs.push(run);
  }
  const at: number[] = [];
  for (const run of runs) {
    let x = run.at;
    for (let i = run.first; i < run.first + run.count; i += 1) {
      at[i] = x;
      x += items[i].size + gap;
    }
  }
  return at;
}

/**
 * Where each of `nodes` stands in a block of them, from the block's top left, and the block's size: as they stand
 * now, or in rows no wider than `across` when the shapes themselves lie on each other (as a drawing drafted at one
 * point has them; captions reaching over a neighbour are an arrangement still).
 */
export function arrangement(nodes: readonly SceneNode[], reach: (node: SceneNode) => Reach, across: number): { at: Map<SceneNode, Point>; width: number; height: number } {
  const rooms = nodes.map((node) => roomOf(node, reach(node)));
  const at = new Map<SceneNode, Point>();
  if (!nodes.some((node, i) => nodes.slice(i + 1).some((other) => overlaps(node, other)))) {
    const box = hull(rooms);
    nodes.forEach((node) => at.set(node, { x: node.x - box.x, y: node.y - box.y }));
    return { at, width: box.width, height: box.height };
  }
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  let width = 0;
  nodes.forEach((node, i) => {
    const room = rooms[i];
    if (x > 0 && x + room.width > across) {
      x = 0;
      y += rowHeight + GAP_Y;
      rowHeight = 0;
    }
    at.set(node, { x: x + node.x - room.x, y: y + node.y - room.y });
    width = Math.max(width, x + room.width);
    rowHeight = Math.max(rowHeight, room.height);
    x += room.width + GAP_X;
  });
  return { at, width, height: y + rowHeight };
}
