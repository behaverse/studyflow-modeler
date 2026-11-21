/**
 * A long flow on several lines, as text wraps (the mixed format, `index.ts`): cut where one flow alone carries
 * on, each line laid out from the left edge as a flow of its own, and that one flow led back round the lines to the
 * start of the next.
 */

import { BPMN } from '@core/constants.ts';
import { isBpmnSubtypeOf } from '@core/notation/bpmn.ts';

import { GAP_X } from '@canvas/study/layout/geometry.ts';
import type { Flow } from '@canvas/study/layout/graph.ts';
import type { Point, SceneEdge, SceneNode } from '@canvas/study/scene.ts';

/** Room between two lines, which the flow comes back along; beside the lines, where it runs down; and how far off them it stays. */
export const LINE_GAP = 60;
export const RETURN_MARGIN = 30;
export const RETURN_CLEAR = 20;

/** A flow that carries on along the next line, and its way there as its flow was laid out: `turned` a quarter, or as the page has it. */
export interface LineReturn {
  edge: SceneEdge;
  turned: boolean;
  path: Point[];
}

/** That a flow may wrap: how long a line may be, and the flows that carry on, gathered as the lines are placed. */
export interface Wrap {
  width: number;
  returns: LineReturn[];
}

/** Where a flow is cut: after a layer, between the two shapes its one flow there joins. */
export interface Cut {
  after: number;
  edge: SceneEdge;
}

/**
 * Where a flow longer than `width` is cut into lines of about one length: after a layer no shape spans, which one
 * sequence flow alone crosses, from a shape in that layer to one in the next. A line with no such place near its end
 * runs on.
 */
export function cutsOf(
  placed: readonly SceneNode[], flow: Flow, layer: ReadonlyMap<SceneNode, number>, spanOf: (node: SceneNode) => number,
  roomWidth: (node: SceneNode) => number, width: number,
): Cut[] {
  const end = (shape: SceneNode): number => layer.get(shape)! + spanOf(shape);
  const layers = Math.max(0, ...placed.map((shape) => end(shape) + 1));
  // How long the flow is up to the end of each layer.
  const upTo: number[] = [];
  for (let l = 0, along = 0; l < layers; l += 1) {
    along += Math.max(0, ...placed.filter((shape) => layer.get(shape) === l && spanOf(shape) === 0).map(roomWidth)) + GAP_X;
    upTo[l] = along;
  }
  const total = (upTo[layers - 1] ?? GAP_X) - GAP_X;
  if (total <= width) return [];
  const lines = Math.ceil(total / width);

  const cutAfter = (c: number): Cut | undefined => {
    if (placed.some((shape) => layer.get(shape)! <= c && end(shape) > c)) return undefined;
    const crossing = placed.flatMap((a) => flow.after.get(a)!.filter((b) => (layer.get(a)! <= c) !== (layer.get(b)! <= c)).map((b) => [a, b] as const));
    if (crossing.length !== 1) return undefined;
    const [[a, b]] = crossing;
    const edge = a.outgoing.find((one) => one.target === b && isBpmnSubtypeOf(one.type, BPMN.SequenceFlow));
    return edge && end(a) === c && layer.get(b) === c + 1 ? { after: c, edge } : undefined;
  };
  const cuts: Cut[] = [];
  for (let line = 1; line < lines; line += 1) {
    const ideal = (line * total) / lines;
    const off = (c: number): number => Math.abs(upTo[c] - ideal);
    const near = Array.from({ length: layers - 1 }, (_, c) => c)
      .filter((c) => c > (cuts.at(-1)?.after ?? -1) && off(c) <= total / (2 * lines))
      .sort((p, q) => off(p) - off(q));
    const cut = near.map(cutAfter).find((one) => one !== undefined);
    if (cut) cuts.push(cut);
  }
  return cuts;
}
