/**
 * The room a shape takes in the layout: its box and what goes with it (what sits on it, its caption and theirs); and
 * the quarter turn that lays a flow out down the page.
 */

import { hull } from '@canvas/study/layout/geometry.ts';
import type { Bounds, Scene, SceneNode } from '@canvas/study/scene.ts';
import { hostOf } from '@canvas/study/tree.ts';

/** How far the things that go with a shape (what sits on it, its caption and theirs) reach past each side of its box. */
export interface Reach {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const NO_REACH: Reach = { left: 0, top: 0, right: 0, bottom: 0 };

export interface Size {
  width: number;
  height: number;
}

/** A shape's reach as it stands, or once it is `size`. */
export type ReachOf = (node: SceneNode, size?: Size) => Reach;

/**
 * How far each shape's boundary events and captions reach past its box. A shape the layout sizes anew (a container,
 * round what it holds) is asked at that size: each event keeps its share of the shape's sides, as `follow` moves it,
 * and a caption its place by what it captions.
 */
export function reaches(scene: Scene, nodes: readonly SceneNode[]): ReachOf {
  const onIt = new Map<SceneNode, SceneNode[]>();
  for (const node of nodes) {
    const host = hostOf(scene, node);
    if (host) onIt.set(host, [...(onIt.get(host) ?? []), node]);
  }
  const from = (box: Bounds, corner: Bounds): Bounds => ({ x: box.x - corner.x, y: box.y - corner.y, width: box.width, height: box.height });
  const goesWith = new Map(nodes.map((node) => [node, {
    caption: node.label && from(node.label, node),
    events: (onIt.get(node) ?? []).map((event) => ({
      share: { x: (event.x + event.width / 2 - node.x) / node.width, y: (event.y + event.height / 2 - node.y) / node.height },
      width: event.width,
      height: event.height,
      caption: event.label && from(event.label, event),
    })),
  }] as const));
  return (node, size = node) => {
    const parts = goesWith.get(node);
    if (!parts) return NO_REACH;
    const boxes: Bounds[] = [{ x: 0, y: 0, width: size.width, height: size.height }];
    if (parts.caption) boxes.push(parts.caption);
    for (const event of parts.events) {
      // On whole units, as `follow` sets it.
      const box = { x: Math.round(event.share.x * size.width - event.width / 2), y: Math.round(event.share.y * size.height - event.height / 2), width: event.width, height: event.height };
      boxes.push(box);
      if (event.caption) boxes.push({ ...event.caption, x: box.x + event.caption.x, y: box.y + event.caption.y });
    }
    const all = hull(boxes);
    return { left: -all.x, top: -all.y, right: all.x + all.width - size.width, bottom: all.y + all.height - size.height };
  };
}

/** A shape's box with the room what goes with it takes. */
export function roomOf(node: SceneNode, reach: Reach): Bounds {
  return { x: node.x - reach.left, y: node.y - reach.top, width: node.width + reach.left + reach.right, height: node.height + reach.top + reach.bottom };
}

/** A reach turned a quarter, as `turn` turns a shape. */
export function turned(reach: Reach): Reach {
  return { left: reach.top, top: reach.left, right: reach.bottom, bottom: reach.right };
}

/** A shape turned a quarter about the page's diagonal: across becomes down. */
export function turn(node: SceneNode): void {
  [node.x, node.y, node.width, node.height] = [node.y, node.x, node.height, node.width];
}
