import { BPMN } from '@core/constants.ts';
import { centerOf } from '@core/document/outline.ts';

import { idsIn } from '@canvas/study/elements.ts';
import { hull, pointInBox } from '@canvas/study/geometry.ts';
import { boxOf, delta, GROUP_PAD, setBox } from '@canvas/study/layout/geometry.ts';
import { isLane, isPool } from '@canvas/study/layout/holdings.ts';
import { roomOf, type Reach } from '@canvas/study/layout/room.ts';
import type { Bounds, Scene, SceneElement, SceneNode } from '@canvas/study/scene.ts';
import { hostOf } from '@canvas/study/tree.ts';

/** A boundary event follows its activity, a note what it annotates, a group the shapes it held. */
export function follow(scene: Scene, nodes: readonly SceneNode[], before: ReadonlyMap<SceneNode, Bounds>, reach: (node: SceneNode) => Reach): void {
  for (const node of nodes) {
    const host = hostOf(scene, node);
    if (!host) continue;
    // Where it sat on its activity's outline, kept as a share of the activity's size.
    const was = before.get(host)!;
    const at = centerOf(before.get(node)!);
    const share = { x: (at.x - was.x) / was.width, y: (at.y - was.y) / was.height };
    setBox(node, { ...boxOf(node), x: host.x + share.x * host.width - node.width / 2, y: host.y + share.y * host.height - node.height / 2 });
  }
  for (const note of nodes.filter((node) => node.type === BPMN.TextAnnotation)) {
    const link = [...note.incoming, ...note.outgoing][0];
    const other = link && (link.source === note ? link.target : link.source);
    if (!other || !before.has(other)) continue;
    const by = delta(other, before);
    const was = before.get(note)!;
    setBox(note, { ...was, x: was.x + by.x, y: was.y + by.y });
  }
  for (const group of nodes.filter((node) => node.type === BPMN.Group)) {
    const was = before.get(group)!;
    // The shapes it held: those that stood inside it, and those its category names.
    const [value] = idsIn(group.element.categoryValueRef);
    const named = (node: SceneNode): boolean => !!value && idsIn(node.element.categoryValueRef).includes(value);
    const members = nodes.filter((node) => node.type !== BPMN.Group && !isLane(node) && !isPool(node) && (pointInBox(centerOf(before.get(node)!), was) || named(node)));
    if (members.length === 0) continue;
    // Shapes that kept their arrangement keep their group as it was drawn; else it is drawn round them afresh.
    const by = members.map((node) => delta(node, before));
    if (by.every((d) => d.x === by[0].x && d.y === by[0].y)) {
      setBox(group, { ...was, x: was.x + by[0].x, y: was.y + by[0].y });
      continue;
    }
    const box = hull(members.map((node) => roomOf(node, reach(node))));
    setBox(group, { x: box.x - GROUP_PAD, y: box.y - GROUP_PAD, width: box.width + 2 * GROUP_PAD, height: box.height + 2 * GROUP_PAD });
  }
}

/** A shape's pinned caption goes with it; a flow's is unpinned, to be placed afresh on its new route. */
export function pinnedCaptions(scene: Scene, before: ReadonlyMap<SceneNode, Bounds>, laid: (element: SceneElement) => boolean): SceneElement[] {
  const moved: SceneElement[] = [];
  for (const element of scene.elementsById.values()) {
    if (element.kind !== 'label' || !element.pinned || !laid(element.owner)) continue;
    if (element.owner.kind === 'edge') {
      element.pinned = false;
      moved.push(element);
      continue;
    }
    const by = delta(element.owner, before);
    if (by.x === 0 && by.y === 0) continue;
    element.x += by.x;
    element.y += by.y;
    moved.push(element);
  }
  return moved;
}
