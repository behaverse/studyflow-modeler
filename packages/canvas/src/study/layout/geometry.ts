/**
 * The layout's measures and its arithmetic on boxes: the room it leaves between things, and the helpers every part of
 * it shares.
 */

import type { Bounds, Point, SceneElement, SceneNode } from '@canvas/study/scene.ts';

/** Room between layers and between rows, round what a container holds, between pools and round a group's shapes. */
export const GAP_X = 60;
export const GAP_Y = 40;
export const PAD = 30;
export const POOL_GAP = 40;
export const GROUP_PAD = 20;
/** Room above an open sub-process's contents, for its name; how low a lane or pool with nothing in it is. */
export const HEADER = 20;
export const EMPTY_BAND = 120;
/** How wide a pool drawn closed is as a column, down the page: room for its name, as a step has. */
export const COLLAPSED_POOL_WIDTH = 100;
/** The width of the rows for shapes no flow joins, when they had no arrangement of their own. */
export const KEPT_ROW = 800;

export function isNode(element: SceneElement): element is SceneNode {
  return element.kind === 'node';
}

export function boxOf(node: SceneNode): Bounds {
  return { x: node.x, y: node.y, width: node.width, height: node.height };
}

export function setBox(node: SceneNode, box: Bounds): void {
  node.x = Math.round(box.x);
  node.y = Math.round(box.y);
  node.width = Math.round(box.width);
  node.height = Math.round(box.height);
}

export function sameBox(node: SceneNode, box: Bounds): boolean {
  return node.x === box.x && node.y === box.y && node.width === box.width && node.height === box.height;
}

export function delta(node: SceneNode, before: ReadonlyMap<SceneNode, Bounds>): Point {
  const was = before.get(node)!;
  return { x: node.x - was.x, y: node.y - was.y };
}

export function cornerOf(boxes: readonly Bounds[]): Point | undefined {
  return boxes.length === 0 ? undefined : { x: Math.min(...boxes.map((box) => box.x)), y: Math.min(...boxes.map((box) => box.y)) };
}

export function hull(boxes: readonly Bounds[]): Bounds {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : 0;
}

export function overlaps(a: Bounds, b: Bounds): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function inside(box: Bounds, point: Point): boolean {
  return point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;
}
