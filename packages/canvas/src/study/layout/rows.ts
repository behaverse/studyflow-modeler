/** The layout's rows: which line of its band each shape stands on. */

import { firstOf, isExit, type Flow } from '@canvas/study/layout/graph.ts';
import type { SceneNode } from '@canvas/study/scene.ts';

/**
 * Each shape's row in its band, from 0 down: its predecessors' middle row when free (in every layer the shape spans),
 * else the next free one below. The branches of a split stand round its row in their order, the middle one on it (the
 * first of two), so a split and its join share a line. Shapes that want one row take it in the order they stand down
 * the page and never pass each other, so a second layout finds them as the first left them.
 */
export function rowsOf(
  shapes: readonly SceneNode[], layer: ReadonlyMap<SceneNode, number>, flow: Flow, bandOf: (node: SceneNode) => number,
  spanOf: (node: SceneNode) => number,
): Map<SceneNode, number> {
  const row = new Map<SceneNode, number>();
  const taken = new Set<string>();
  const layers = Math.max(0, ...shapes.map((shape) => layer.get(shape)! + 1));
  for (let l = 0; l < layers; l += 1) {
    const wanted = (node: SceneNode): number => {
      const rows = flow.prev.get(node)!.filter((source) => row.has(source) && bandOf(source) === bandOf(node)).map((source) => row.get(source)!).sort((a, b) => a - b);
      return rows.length > 0 ? rows[Math.floor((rows.length - 1) / 2)] : 0;
    };
    const exit = (node: SceneNode): number => (isExit(node, flow) ? 1 : 0);
    const here = shapes.filter((shape) => layer.get(shape) === l)
      .sort((a, b) => bandOf(a) - bandOf(b) || exit(a) - exit(b) || wanted(a) - wanted(b) || firstOf(a, flow) - firstOf(b, flow) || a.y - b.y);
    // Where a shape comes among the branches of its split that stand in this layer, from the middle one. What a
    // boundary event leads to is no branch: it takes the next free row under the activity's own.
    const fromMiddle = (node: SceneNode): number => {
      const split = flow.prev.get(node)![0];
      if (!split || flow.prev.get(node)!.length > 1 || flow.byEvent.has(node)) return 0;
      const branches = flow.next.get(split)!.filter((branch, i, all) => all.indexOf(branch) === i && here.includes(branch)
        && bandOf(branch) === bandOf(node) && !exit(branch) && !flow.byEvent.has(branch) && flow.prev.get(branch)!.length === 1);
      return branches.indexOf(node) - Math.floor((branches.length - 1) / 2);
    };
    for (const node of here) {
      // An exit wants its split's row, which it shares a layer with: it takes the free one under it.
      const want = exit(node) ? row.get(flow.prev.get(node)![0]) ?? 0 : wanted(node) + fromMiddle(node);
      const spanned = Array.from({ length: spanOf(node) + 1 }, (_, i) => l + i);
      const isFree = (r: number): boolean => spanned.every((m) => !taken.has(`${bandOf(node)}:${m}:${r}`));
      let at = want;
      while (!isFree(at)) at += 1;
      for (const m of spanned) taken.add(`${bandOf(node)}:${m}:${at}`);
      row.set(node, at);
    }
  }
  // A branch may have gone above its band's first row: each band's rows count from its topmost.
  const first = new Map<number, number>();
  for (const [node, at] of row) first.set(bandOf(node), Math.min(first.get(bandOf(node)) ?? at, at));
  for (const [node, at] of row) row.set(node, at - first.get(bandOf(node))!);
  return row;
}
