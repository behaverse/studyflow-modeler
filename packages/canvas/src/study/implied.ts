/** Links a view draws that the file does not hold (the README says which); no element, so nothing hits, selects or keeps one. */

import { BPMN, STUDYFLOW } from '@core/constants.ts';
import { isDataShape } from '@core/document/outline.ts';
import { isDataAssociationType } from '@core/element/index.ts';

import { idsIn } from '@canvas/study/elements.ts';
import { straightRoute } from '@canvas/study/orthogonal.ts';
import type { Point, Scene, SceneEdge, SceneElement, SceneNode } from '@canvas/study/scene.ts';
import { isHidden, visibleEndpointOf } from '@canvas/study/tree.ts';

export interface ImpliedLink {
  /** The flow it is drawn as: the data association it stands for, or an association, which points nowhere. */
  readonly type: string;
  readonly source: SceneNode;
  readonly target: SceneNode;
  readonly waypoints: Point[];
  /** The colour of the association it stands for. */
  readonly stroke?: string;
}

/** The links a view drilled into `scope` (none: the whole diagram) draws that the file does not hold. */
export function impliedLinks(scene: Scene, scope?: SceneNode): ImpliedLink[] {
  const shown = (element: SceneElement): boolean => !isHidden(element, scope);
  const links = new Map<string, ImpliedLink>();
  const link = (type: string, source: SceneNode, target: SceneNode, stroke?: string): void => {
    const key = `${type} ${source.id} ${target.id}`;
    if (!links.has(key)) links.set(key, { type, source, target, waypoints: straightRoute(source, target), ...(stroke ? { stroke } : {}) });
  };
  for (const element of scene.elementsById.values()) {
    if (element.kind === 'edge' && isDataAssociationType(element.type)) {
      const ends = standIn(element, scope, shown);
      if (!ends) continue;
      const input = element.type === BPMN.DataInputAssociation;
      link(element.type, input ? ends.data : ends.container, input ? ends.container : ends.data, element.stroke);
    } else if (element.kind === 'node' && shown(element)) {
      const schema = schemaOf(scene, element);
      if (schema && shown(schema)) link(BPMN.Association, element, schema);
    }
  }
  return [...links.values()];
}

/** The data and the closed sub-process drawn for the hidden step; nothing when that sub-process has its own such association. */
function standIn(
  association: SceneEdge, scope: SceneNode | undefined, shown: (element: SceneElement) => boolean,
): { data: SceneNode; container: SceneNode } | undefined {
  const input = association.type === BPMN.DataInputAssociation;
  const [data, step] = input ? [association.source, association.target] : [association.target, association.source];
  if (!data || !step || !isDataShape(data.type) || !shown(data) || shown(step)) return undefined;
  const container = visibleEndpointOf(step, scope);
  if (container === step || !shown(container)) return undefined;
  const own = (input ? data.outgoing : data.incoming)
    .some((edge) => edge.type === association.type && (input ? edge.target : edge.source) === container);
  return own ? undefined : { data, container };
}

/** The schema the `schema` of `node` names, as the scene draws it. */
function schemaOf(scene: Scene, node: SceneNode): SceneNode | undefined {
  const { model } = scene;
  const schema = scene.elementsById.get(idsIn(model.attribute(node.element, 'schema'))[0] ?? '');
  if (schema?.kind !== 'node' || schema === node) return undefined;
  const type = model.extensionType(schema.element);
  return type && model.metamodel.isA(type, STUDYFLOW.Schema) ? schema : undefined;
}
