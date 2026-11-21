/**
 * What stands under a shape, as its caption does: the end each boundary event on its bottom edge leads to, under that
 * event, and the data only it uses, side by side under its middle, or over it where ends hang under it.
 */

import { BPMN } from '@core/constants.ts';
import { centerOf } from '@core/document/outline.ts';
import { isBpmnSubtypeOf } from '@core/notation/bpmn.ts';

import { idsIn } from '@canvas/study/elements.ts';
import { alongLine } from '@canvas/study/layout/line.ts';
import { roomOf, type Reach } from '@canvas/study/layout/room.ts';
import type { Point, SceneNode } from '@canvas/study/scene.ts';

/** Room between the things under one shape: their captions are part of their room, so less than between layers. */
const UNDER_GAP = 20;
/** The room left under a shape's middle for the messages it sends and takes, which leave it straight down. */
const CHANNEL = 40;

/** What stands under a shape, and over it: where each thing's box goes, and the room it all takes. */
export interface Under {
  nodes: SceneNode[];
  /** Each one's corner, from the left of the shape's box and the top of its row. */
  at: Point[];
  /** Which of them stand over the shape. */
  over: boolean[];
  /** How far they reach past the shape's box on each side, how tall the row under it is, and the row over it. */
  left: number;
  right: number;
  height: number;
  overHeight: number;
}

/** An end under an activity: where its boundary event's middle stands, from the left of the activity once it is `width` wide. */
export interface HungEnd {
  host: SceneNode;
  middle(width: number): number;
}

/**
 * The ends that hang under an activity among `shapes`: the one thing a boundary event on the bottom edge leads to,
 * which nothing else leads to. The event keeps its share of the activity's width, on whole units, as `follow` sets it.
 */
export function hungEnds(shapes: readonly SceneNode[], events: readonly SceneNode[]): Map<SceneNode, HungEnd> {
  const flows = (node: SceneNode, way: 'incoming' | 'outgoing'): number =>
    node[way].filter((edge) => isBpmnSubtypeOf(edge.type, BPMN.SequenceFlow) || isBpmnSubtypeOf(edge.type, BPMN.MessageFlow)).length;
  const hung = new Map<SceneNode, HungEnd>();
  for (const event of events) {
    const host = shapes.find((shape) => shape.id === idsIn(event.element.attachedToRef)[0]);
    const end = event.outgoing.length === 1 ? event.outgoing[0].target : undefined;
    const middle = centerOf(event);
    if (!host || !end || !shapes.includes(end) || end.parent !== host.parent || middle.y < host.y + host.height - 1) continue;
    if (!isBpmnSubtypeOf(end.type, BPMN.EndEvent) || flows(end, 'incoming') !== 1 || flows(end, 'outgoing') !== 0) continue;
    const share = (middle.x - host.x) / host.width;
    const half = event.width / 2;
    hung.set(end, { host, middle: (width) => Math.round(share * width - half) + half });
  }
  return hung;
}

/**
 * What stands under a shape `width` wide: its `ends` in a row, each under where it wants its middle (from the left of
 * the shape's box), none on another; or its `data` in a row, side by side as they stand, round the shape's middle, on
 * both sides of a channel when it is to be `kept` clear. With both, the data stand over the shape, out of the ends' way.
 */
export function underOf(
  width: number, ends: readonly { node: SceneNode; want: number }[], data: readonly SceneNode[], kept: boolean,
  reach: (node: SceneNode) => Reach,
): Under | undefined {
  if (ends.length + data.length === 0) return undefined;
  const room = (node: SceneNode) => roomOf(node, reach(node));
  const byPlace = (p: SceneNode, q: SceneNode): number => p.x - q.x || (p.id < q.id ? -1 : 1);

  const hung = [...ends].sort((p, q) => p.want - q.want || byPlace(p.node, q.node));
  // A room's middle is not its shape's when a caption stands to one side: the shape is what goes under its event.
  const lean = (node: SceneNode): number => room(node).x + room(node).width / 2 - (node.x + node.width / 2);
  const hungLeft = alongLine(hung.map(({ node, want }) => ({ want: want + lean(node), size: room(node).width })), UNDER_GAP, -Infinity);
  const hungHeight = Math.max(0, ...hung.map(({ node }) => room(node).height));

  const used = [...data].sort(byPlace);
  const widths = used.map((node) => room(node).width);
  const total = (sizes: readonly number[]): number => sizes.reduce((sum, size) => sum + size + UNDER_GAP, -UNDER_GAP);
  // With a channel, half stand on each side of it (the odd one on the left); without, they stand as one block.
  const before = kept ? Math.ceil(used.length / 2) : used.length;
  const usedLeft: number[] = [];
  let x = kept ? width / 2 - CHANNEL / 2 - total(widths.slice(0, before)) : width / 2 - total(widths) / 2;
  used.forEach((_, i) => {
    if (kept && i === before) x = width / 2 + CHANNEL / 2;
    usedLeft[i] = x;
    x += widths[i] + UNDER_GAP;
  });
  const usedHeight = Math.max(0, ...used.map((node) => room(node).height));
  const usedOver = hung.length > 0;

  const nodes = [...hung.map(({ node }) => node), ...used];
  const left = [...hungLeft, ...usedLeft];
  return {
    nodes,
    at: nodes.map((node, i) => ({ x: left[i] + node.x - room(node).x, y: node.y - room(node).y })),
    over: nodes.map((_, i) => usedOver && i >= hung.length),
    left: Math.max(0, -Math.min(...left)),
    right: Math.max(0, Math.max(...nodes.map((node, i) => left[i] + room(node).width)) - width),
    height: usedOver ? hungHeight : usedHeight,
    overHeight: usedOver ? usedHeight : 0,
  };
}
