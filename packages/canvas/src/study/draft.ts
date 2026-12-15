/** A draft is written into the study's layout, so the import reads it as if the file held it. */

import { BPMN } from '@core/constants.ts';
import { isDataAssociationType } from '@core/element/index.ts';
import type { Drawing, Element, StudyModel } from '@core/model/index.ts';
import { boxToText, pointsToText } from '@core/model/spelling.ts';
import { isBpmnSubtypeOf } from '@core/notation/bpmn.ts';

import { drawActors } from '@canvas/study/actors.ts';
import { drawingOf, lookOf, writeLayout } from '@canvas/study/di.ts';
import { listOf, refOf } from '@canvas/study/elements.ts';
import { importStudy, readBox, type ImportOptions } from '@canvas/study/import.ts';
import { syncLabel } from '@canvas/study/labels.ts';
import { autoLayout } from '@canvas/study/layout/index.ts';
import { Mutator } from '@canvas/study/mutator.ts';
import { routeFor } from '@canvas/study/orthogonal.ts';
import { defaultSizeFor } from '@canvas/study/prototype.ts';
import type { Bounds, Scene, SceneNode } from '@canvas/study/scene.ts';
import { contentsOf } from '@canvas/study/tree.ts';

const DATA_ASSOCIATIONS = ['dataInputAssociations', 'dataOutputAssociations'];
/** How far a drafted note stands from what it annotates. */
const NOTE_GAP = 20;

interface Draft {
  shapes: Element[];
  edges: Element[];
}

/** Draft a drawing for `model` when it holds none; whether it did. */
function draftDrawing(model: StudyModel): boolean {
  if (Object.keys(model.study.layout).length > 0) return false;
  // A collaboration whose pools hold no process (a study's actors) only declares them: the drawing stands on the process.
  const { roots } = model.study;
  const root = roots.find((element) => model.host(element) === BPMN.Collaboration && listOf(element, 'participants').some((pool) => pool.processRef))
    ?? roots.find((element) => model.host(element) === BPMN.Process);
  if (!root) return false;
  const draft: Draft = { shapes: [], edges: [] };
  if (model.host(root) === BPMN.Collaboration) {
    for (const pool of listOf(root, 'participants')) {
      draft.shapes.push(pool);
      const process = refOf(model, pool, 'processRef');
      if (process) drawContents(model, process, draft);
    }
    draft.edges.push(...listOf(root, 'messageFlows'));
    drawArtifacts(model, root, draft);
  } else {
    drawContents(model, root, draft);
  }
  place(model, draft);
  // A pool with no process is BPMN's black box: drawn closed, a strip for its name.
  for (const pool of listOf(root, 'participants')) {
    if (!pool.processRef && pool.id) model.study.layout[pool.id] = { ...model.study.layout[pool.id], isExpanded: false };
  }
  if (root !== model.primaryRoot()) model.study.diagram = [{ plane: { bpmnElement: root.id! } }];
  return true;
}

/** A closed sub-process's contents are drafted whole when the drawing leaves some out; what it did place is set aside to put back. */
function draftClosedContents(model: StudyModel): { planes: string[]; placed: Record<string, Drawing> } {
  const { layout } = model.study;
  const drawn = (element: Element): boolean => ['bounds', 'waypoint'].some((key) => key in (layout[element.id!] ?? {}));
  const further = new Set((model.study.diagram ?? []).map((diagram) => ((diagram as Element).plane as Element | undefined)?.bpmnElement));
  const drafts = new Map<string, Draft>();
  for (const [id, drawing] of Object.entries(layout)) {
    const closed = model.get(id);
    if (!closed || drawing.isExpanded !== false || further.has(id)) continue;
    const draft: Draft = { shapes: [], edges: [] };
    drawContents(model, closed, draft);
    if (![...draft.shapes, ...draft.edges].every(drawn)) drafts.set(id, draft);
  }
  const inside = new Set([...drafts.values()].flatMap((draft) => draft.shapes.map((shape) => shape.id)));
  const planes = [...drafts.keys()].filter((id) => !inside.has(id));
  const placed: Record<string, Drawing> = {};
  for (const draft of planes.map((id) => drafts.get(id)!)) {
    for (const element of [...draft.shapes, ...draft.edges].filter(drawn)) {
      placed[element.id!] = layout[element.id!];
      const look = lookOf(layout[element.id!]);
      if (look) layout[element.id!] = look;
      else delete layout[element.id!];
    }
    place(model, draft);
  }
  return { planes, placed };
}

/** However deep, with the data it reads and writes, its notes and its lanes. */
function drawContents(model: StudyModel, container: Element, draft: Draft): void {
  for (const element of listOf(container, 'flowElements')) {
    if (isBpmnSubtypeOf(model.host(element), BPMN.SequenceFlow)) draft.edges.push(element);
    else if (model.host(element) !== BPMN.DataObject) draft.shapes.push(element);
    draft.edges.push(...DATA_ASSOCIATIONS.flatMap((name) => listOf(element, name)).filter((association) => isDrawnAssociation(model, association)));
    drawContents(model, element, draft);
  }
  drawArtifacts(model, container, draft);
  const drawLanes = (holder: Element | undefined): void => {
    for (const lane of listOf(holder, 'lanes')) {
      draft.shapes.push(lane);
      drawLanes(lane.childLaneSet as Element | undefined);
    }
  };
  for (const laneSet of listOf(container, 'laneSets')) drawLanes(laneSet);
}

function drawArtifacts(model: StudyModel, container: Element, draft: Draft): void {
  for (const artifact of listOf(container, 'artifacts')) (isBpmnSubtypeOf(model.host(artifact), BPMN.Association) ? draft.edges : draft.shapes).push(artifact);
}

/** Each shape at the origin and each flow a stub, in drafted order so a draft always lays out alike; a look given is kept. */
function place(model: StudyModel, { shapes, edges }: Draft): void {
  const typeOf = (element: Element): string => model.host(element);
  const boxes = new Map<Element, Bounds>(shapes.map((shape) => [shape, { x: 0, y: 0, ...(typeOf(shape) === BPMN.Group ? { width: 0, height: 0 } : defaultSizeFor(typeOf(shape))) }] as const));
  for (const link of edges.filter((edge) => typeOf(edge) === BPMN.Association)) {
    const [from, to] = [refOf(model, link, 'sourceRef'), refOf(model, link, 'targetRef')];
    const [note, other] = from && typeOf(from) === BPMN.TextAnnotation ? [from, to] : [to, from];
    const [at, beside] = [note && boxes.get(note), other && boxes.get(other)];
    if (note && typeOf(note) === BPMN.TextAnnotation && at && beside) boxes.set(note, { ...at, x: beside.width + NOTE_GAP, y: -at.height - NOTE_GAP });
  }
  // The elements that sit on an activity are placed on its lower edge, spread along it.
  const onHost = new Map<Element, Element[]>();
  for (const shape of shapes) {
    const host = refOf(model, shape, 'attachedToRef');
    if (host) onHost.set(host, [...(onHost.get(host) ?? []), shape]);
  }
  for (const [host, events] of onHost) {
    const at = boxes.get(host);
    if (!at) continue;
    events.forEach((event, i) => {
      const drafted = boxes.get(event)!;
      boxes.set(event, { ...drafted, x: at.x + (at.width * (i + 1)) / (events.length + 1) - drafted.width / 2, y: at.y + at.height - drafted.height / 2 });
    });
  }
  const { layout } = model.study;
  const write = (element: Element, drawing: Drawing): void => {
    const look = layout[element.id!];
    delete layout[element.id!];
    layout[element.id!] = { ...drawing, ...look };
  };
  for (const shape of shapes) write(shape, { bounds: boxToText(boxes.get(shape)!), ...(listOf(shape, 'flowElements').length > 0 ? { isExpanded: false } : {}) });
  for (const edge of edges) write(edge, { waypoint: pointsToText([{ x: 0, y: 0 }, { x: 0, y: 0 }]) });
}

const ROUTED = [BPMN.SequenceFlow, BPMN.MessageFlow, BPMN.Association];

/** Route each flow the drawing leaves out, or draws only the look of, both of whose ends it draws. */
function drawFlows(model: StudyModel): void {
  const { layout } = model.study;
  const boxes = new Map<Element, Bounds>();
  for (const [id, drawing] of Object.entries(layout)) {
    const element = model.get(id);
    const at = 'bounds' in drawing ? readBox(drawing.bounds) : undefined;
    if (element && at) boxes.set(element, { x: at.x ?? 0, y: at.y ?? 0, width: at.width ?? 0, height: at.height ?? 0 });
  }
  const undrawn = (flow: Element): boolean => !!flow.id && !('waypoint' in (layout[flow.id] ?? {}));
  const draw = (flow: Element, source: Bounds, target: Bounds): void => {
    layout[flow.id!] = { waypoint: pointsToText(routeFor(model.host(flow), source, target)), ...layout[flow.id!] };
  };
  for (const [activity, at] of boxes) {
    for (const name of DATA_ASSOCIATIONS) {
      for (const association of listOf(activity, name)) {
        const data = dataEndOf(model, association);
        const dataBox = data && boxes.get(data);
        if (!undrawn(association) || !dataBox || !isDrawnAssociation(model, association)) continue;
        const input = model.host(association) === BPMN.DataInputAssociation;
        draw(association, input ? dataBox : at, input ? at : dataBox);
      }
    }
  }
  for (const flow of model.all()) {
    if (!undrawn(flow) || !ROUTED.some((type) => isBpmnSubtypeOf(model.host(flow), type))) continue;
    const [source, target] = [refOf(model, flow, 'sourceRef'), refOf(model, flow, 'targetRef')].map((end) => end && boxes.get(end));
    if (source && target) draw(flow, source, target);
  }
}

/** Whether a data association reads or writes a data shape, which a drawing can end it on. */
function isDrawnAssociation(model: StudyModel, association: Element): boolean {
  const data = dataEndOf(model, association);
  const type = data && model.host(data);
  return type === BPMN.DataObjectReference || type === BPMN.DataStoreReference;
}

/** The data a data association reads or writes: an input's source, an output's target. */
function dataEndOf(model: StudyModel, association: Element): Element | undefined {
  const type = model.host(association);
  if (!isDataAssociationType(type)) return undefined;
  return refOf(model, association, type === BPMN.DataInputAssociation ? 'sourceRef' : 'targetRef');
}

/** An undrawn study's draft becomes its drawing; any other draft is drawn but kept out of the layout until an edit touches it. */
export function sceneOf(model: StudyModel, options: ImportOptions): { scene: Scene; drafted: Set<string> } {
  const whole = draftDrawing(model);
  const drafted = new Set(whole ? [] : draftPlanes(model, options));
  if (!whole) drawFlows(model);
  let scene = importStudy(model, options);
  // An actor the drawing leaves out gets its collapsed pool now, so the flows that reach it can be routed; then read again.
  if (drawActors(new Mutator(scene, () => {}), scene).length > 0) {
    writeLayout(scene);
    drawFlows(model);
    scene = importStudy(model, options);
  }
  if (whole) {
    for (const element of autoLayout(scene)) if (element.kind !== 'label') syncLabel(scene, element);
    writeLayout(scene);
  }
  const { layout } = model.study;
  for (const id of drafted) {
    const look = lookOf(layout[id]);
    if (look) layout[id] = look;
    else delete layout[id];
  }
  return { scene, drafted };
}

/** Lays the drafted planes out whole, then keeps what the drawing placed and the draft only for the rest; returns the drafted ids. */
function draftPlanes(model: StudyModel, options: ImportOptions): string[] {
  const { planes, placed } = draftClosedContents(model);
  if (planes.length === 0) return [];
  const scene = importStudy(model, options);
  const nodes = planes.map((id) => scene.elementsById.get(id) as SceneNode);
  for (const element of autoLayout(scene, { planes: nodes })) if (element.kind !== 'label') syncLabel(scene, element);
  const drafted: string[] = [];
  for (const element of nodes.flatMap(contentsOf)) {
    if (element.kind === 'label') continue;
    if (!(element.id in placed)) drafted.push(element.id);
    model.study.layout[element.id] = placed[element.id] ?? drawingOf(scene, element);
  }
  return drafted;
}
