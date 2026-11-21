/** The layout's layers: how far along the flow each shape stands. */

import { isExit, leadsTo, type Flow } from '@canvas/study/layout/graph.ts';
import type { SceneNode } from '@canvas/study/scene.ts';

/**
 * Each shape's first layer: one past the last layer of its own band that leads to it, and no earlier than any shape
 * that does, so a flow into another band may run straight down or up while a band's own flow always moves right. The
 * flows that loop back are set aside: first those the drawing shows going back within a band (their target wholly
 * before their source, and leading back to it), then any a search still finds. A flow the drawing shows going back
 * counts only while the layers bear it out, its target in an earlier layer than its source: so a second layout reads
 * the loops as the first left them. A start then moves up to just before what it leads to.
 */
export function layersOf(shapes: readonly SceneNode[], flow: Flow, bandOf: (node: SceneNode) => number, spanOf: (node: SceneNode) => number): Map<SceneNode, number> {
  let drawnBack: [SceneNode, SceneNode][] = shapes.flatMap((node) => flow.after.get(node)!
    .filter((target) => bandOf(target) === bandOf(node) && target.x + target.width < node.x && leadsTo(flow, target, node))
    .map((target) => [node, target] as [SceneNode, SceneNode]));
  for (;;) {
    const layer = layering(shapes, flow, bandOf, spanOf, drawnBack);
    const borneOut = drawnBack.filter(([node, target]) => layer.get(target)! + spanOf(target) < layer.get(node)!);
    if (borneOut.length === drawnBack.length) return layer;
    drawnBack = borneOut;
  }
}

/** The layers, with the flows `setAside` (each from a shape back to another) left out of them. */
function layering(
  shapes: readonly SceneNode[], flow: Flow, bandOf: (node: SceneNode) => number, spanOf: (node: SceneNode) => number,
  setAside: readonly [SceneNode, SceneNode][],
): Map<SceneNode, number> {
  const back = new Set(setAside.map(([node, target]) => `${node.id}>${target.id}`));
  const state = new Map<SceneNode, 'open' | 'done'>();
  const finished: SceneNode[] = [];
  const byPlace = (a: SceneNode, b: SceneNode): number => a.x - b.x || a.y - b.y;
  const visit = (node: SceneNode): void => {
    state.set(node, 'open');
    for (const target of [...flow.after.get(node)!].sort(byPlace)) {
      if (back.has(`${node.id}>${target.id}`)) continue;
      if (state.get(target) === 'open') back.add(`${node.id}>${target.id}`);
      else if (!state.has(target)) visit(target);
    }
    state.set(node, 'done');
    finished.push(node);
  };
  const ordered = [...shapes].sort(byPlace);
  for (const node of ordered.filter((shape) => flow.before.get(shape)!.length === 0)) if (!state.has(node)) visit(node);
  for (const node of ordered) if (!state.has(node)) visit(node);

  const layer = new Map<SceneNode, number>();
  // The last layer of each band on some run of flows into a shape, the shape's own included.
  const last = new Map<SceneNode, Map<number, number>>();
  const order = finished.reverse();
  for (const node of order) {
    const into = flow.before.get(node)!.filter((source) => !back.has(`${source.id}>${node.id}`) && layer.has(source));
    const split = isExit(node, flow) ? flow.prev.get(node)![0] : undefined;
    const band = bandOf(node);
    const at = split ? layer.get(split)! : Math.max(0, ...into.map((source) => Math.max(layer.get(source)!, (last.get(source)!.get(band) ?? -1) + 1)));
    layer.set(node, at);
    const seen = new Map<number, number>();
    for (const source of into) for (const [b, l] of last.get(source)!) seen.set(b, Math.max(seen.get(b) ?? 0, l));
    last.set(node, seen.set(band, at + spanOf(node)));
  }
  for (const node of order.filter((shape) => flow.before.get(shape)!.length === 0)) {
    const out = flow.after.get(node)!.filter((target) => !back.has(`${node.id}>${target.id}`));
    if (out.length > 0) layer.set(node, Math.max(layer.get(node)!, Math.min(...out.map((target) => layer.get(target)!)) - 1 - spanOf(node)));
  }
  return layer;
}
