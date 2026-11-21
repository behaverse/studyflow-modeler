/**
 * What a container holds, as the layout sorts it: its lanes, the shapes of its flow, its data, what sits on its
 * activities, and the bands its rows stand in.
 */

import { BPMN } from '@core/constants.ts';
import { isDataShape } from '@core/document/outline.ts';

import { isNode } from '@canvas/study/layout/geometry.ts';
import type { RootElement, SceneElement, SceneNode } from '@canvas/study/scene.ts';
import { isRootElement } from '@canvas/study/scene.ts';
import { isExpanded } from '@canvas/study/tree.ts';

export type Container = SceneNode | RootElement;

/** A band of rows: a lane, or a container that has none. */
export interface Band {
  holder: Container;
  lane?: SceneNode;
}

/** Shapes that divide a container, in the order they stand: down the page where they are stacked, across it where they stand side by side. */
export function inOrder(nodes: readonly SceneNode[]): SceneNode[] {
  const stacked = nodes.some((a) => nodes.some((b) => a !== b && a.x < b.x + b.width && b.x < a.x + a.width));
  return [...nodes].sort((a, b) => (stacked ? a.y - b.y : a.x - b.x));
}

/** The container's lanes, in the order they stand; a lane divided into lanes gives its own. */
export function lanesOf(container: Container): SceneNode[] {
  return allLanes(container).filter((lane) => !lane.children.some(isLane));
}

/** Every lane in the container, a divided lane before the lanes it holds, in the order they stand. */
export function allLanes(container: Container): SceneNode[] {
  return inOrder(container.children.filter(isLane)).flatMap((lane) => [lane, ...allLanes(lane)]);
}

/** How many lanes deep a lane sits, itself counted; none is 0. */
export function laneDepth(lane: SceneNode | undefined): number {
  let depth = 0;
  for (let p = lane; p && isLane(p); p = p.parent) depth += 1;
  return depth;
}

/** The shapes of the container's flow, its lanes' included: not pools, lanes, notes, groups, data or what sits on an activity. */
export function flowShapes(container: Container): SceneNode[] {
  return holdings(container).filter((child) => !isPool(child) && !isArtifact(child.type) && !isDataShape(child.type) && !child.element.attachedToRef);
}

export function dataShapes(container: Container): SceneNode[] {
  return holdings(container).filter((child) => isDataShape(child.type));
}

/** The boundary events on the container's activities, its lanes' included. */
export function boundaryEvents(container: Container): SceneNode[] {
  return holdings(container).filter((child) => !!child.element.attachedToRef);
}

/** The shapes the container holds, its lanes' included, not the lanes. */
export function holdings(container: Container): SceneNode[] {
  return container.children.filter(isNode).flatMap((child) => (isLane(child) ? holdings(child) : [child]));
}

/** The shapes of `among` a data shape (or a loose shape) is joined to, by any flow or association. */
export function linkedShapes(node: SceneNode, among: readonly SceneNode[]): SceneNode[] {
  const ends = [...node.incoming.map((edge) => edge.source), ...node.outgoing.map((edge) => edge.target)];
  return among.filter((shape) => ends.includes(shape));
}

export function isOpenContainer(node: SceneNode): boolean {
  return isExpanded(node) && node.children.some(isNode);
}

export function isArtifact(type: string): boolean {
  return type === BPMN.TextAnnotation || type === BPMN.Group;
}

export function isLane(element: SceneElement): element is SceneNode {
  return element.kind === 'node' && element.type === BPMN.Lane;
}

export function isPool(container: Container): boolean {
  return !isRootElement(container) && container.type === BPMN.Participant;
}

/** A pool drawn closed, BPMN's black box: a strip for its name, nothing laid out inside. */
export function isCollapsedPool(container: Container): boolean {
  return isPool(container) && (container as SceneNode).isExpanded === false;
}
