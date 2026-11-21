/**
 * The flow between a container's shapes, as the layout reads it: what leads to what, which bands are the phases of one
 * flow, and which ends hang under their split.
 */

import { BPMN } from '@core/constants.ts';
import { isBpmnSubtypeOf } from '@core/notation/bpmn.ts';

import { idsIn } from '@canvas/study/elements.ts';
import type { Band } from '@canvas/study/layout/holdings.ts';
import type { SceneNode } from '@canvas/study/scene.ts';

/** The flow between a container's shapes: its sequence flows, and what must stand further right than each shape. */
export interface Flow {
  next: Map<SceneNode, SceneNode[]>;
  prev: Map<SceneNode, SceneNode[]>;
  /** The shapes a shape leads to or sends a message to, and the other way round. */
  after: Map<SceneNode, SceneNode[]>;
  before: Map<SceneNode, SceneNode[]>;
  /** The shapes a boundary event leads to: an exception's way out of its activity, not a branch of it. */
  byEvent: Set<SceneNode>;
}

/** The flow between `shapes`: a boundary event's flows leave from its activity, and a message ends at a shape it reaches. */
export function flowGraph(shapes: readonly SceneNode[], events: readonly SceneNode[]): Flow {
  const inFlow = new Set(shapes);
  const hosts = new Map(events.map((event) => [event, shapes.find((shape) => shape.id === idsIn(event.element.attachedToRef)[0])] as const));
  const shapeOf = (node: SceneNode | undefined): SceneNode | undefined => (node && hosts.has(node) ? hosts.get(node) : node && inFlow.has(node) ? node : undefined);
  const empty = (): Map<SceneNode, SceneNode[]> => new Map(shapes.map((shape) => [shape, [] as SceneNode[]] as const));
  const graph: Flow = { next: empty(), prev: empty(), after: empty(), before: empty(), byEvent: new Set() };
  for (const edge of [...shapes, ...events].flatMap((node) => node.outgoing)) {
    const source = shapeOf(edge.source);
    const target = shapeOf(edge.target);
    const sequence = isBpmnSubtypeOf(edge.type, BPMN.SequenceFlow);
    if (!source || !target || source === target || (!sequence && !isBpmnSubtypeOf(edge.type, BPMN.MessageFlow))) continue;
    if (sequence) {
      graph.next.get(source)!.push(target);
      graph.prev.get(target)!.push(source);
      if (edge.source && hosts.has(edge.source)) graph.byEvent.add(target);
    }
    graph.after.get(source)!.push(target);
    graph.before.get(target)!.push(source);
  }
  return graph;
}

/** Whether `from` leads to `to`, by any run of flows or messages. */
export function leadsTo(flow: Flow, from: SceneNode, to: SceneNode): boolean {
  const seen = new Set([from]);
  for (const queue = [from]; queue.length > 0;) {
    for (const next of flow.after.get(queue.pop()!)!) {
      if (next === to) return true;
      if (!seen.has(next)) queue.push(seen.add(next) && next);
    }
  }
  return false;
}

/**
 * Whether the bands are the phases of one flow: lanes of one holder, which alone hold shapes, with flows from one
 * lane into another that all (a loop's return aside) lead into a later lane.
 */
export function isPhased(bands: readonly Band[], shapes: readonly SceneNode[], flow: Flow, bandOf: (node: SceneNode) => number): boolean {
  const holder = bands.find((b) => b.lane)?.holder;
  if (!holder || shapes.some((shape) => bands[bandOf(shape)].holder !== holder || !bands[bandOf(shape)].lane)) return false;
  let handsOn = false;
  for (const source of shapes) {
    for (const target of flow.next.get(source)!) {
      if (bandOf(target) === bandOf(source) || leadsTo(flow, target, source)) continue;
      if (bandOf(target) < bandOf(source)) return false;
      handsOn = true;
    }
  }
  return handsOn;
}

/** `flow` without what runs from one band into another. */
export function withinBands(flow: Flow, bandOf: (node: SceneNode) => number): Flow {
  const within = (links: Map<SceneNode, SceneNode[]>): Map<SceneNode, SceneNode[]> =>
    new Map([...links].map(([node, others]) => [node, others.filter((other) => bandOf(other) === bandOf(node))] as const));
  return { next: within(flow.next), prev: within(flow.prev), after: within(flow.after), before: within(flow.before), byEvent: flow.byEvent };
}

/**
 * An end that one branch of a split runs into, and nothing else: it sits under the split, in the split's layer. What a
 * boundary event leads to is no branch of its activity, so an activity's one next step keeps its line.
 */
export function isExit(node: SceneNode, flow: Flow): boolean {
  const into = flow.prev.get(node)!;
  return isBpmnSubtypeOf(node.type, BPMN.EndEvent) && flow.next.get(node)!.length === 0 && into.length === 1
    && !flow.byEvent.has(node) && flow.next.get(into[0])!.filter((branch) => !flow.byEvent.has(branch)).length > 1;
}

/** Where a shape comes in its first predecessor's list of successors: which branch of a split it is. */
export function firstOf(node: SceneNode, flow: Flow): number {
  const source = flow.prev.get(node)![0];
  return source ? flow.next.get(source)!.indexOf(node) : 0;
}
