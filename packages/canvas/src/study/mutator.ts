/** The one committed writer. It never writes the DI: `di.ts` rewrites that from the scene on each commit. */

import { BPMN } from '@core/constants.ts';
import { isDataAssociationType } from '@core/element/index.ts';
import { isElement, type Element, type StudyModel } from '@core/model/index.ts';
import { isBpmnSubtypeOf } from '@core/notation/bpmn.ts';

import {
  applyBandName,
  isChoreographyTask,
  tasksReferencing,
  type ParticipantBand,
} from '@canvas/study/choreography.ts';
import { normalizeColors } from '@canvas/study/color.ts';
import { formatFont, mergeFont, type FontPatch } from '@canvas/study/font.ts';
import {
  activityOf,
  dataAssociationEnds,
  pruneDataAssociation,
  wireDataAssociation,
} from '@canvas/study/dataAssociation.ts';
import { IdGenerator } from '@canvas/study/ids.ts';
import { syncLabel } from '@canvas/study/labels.ts';
import { addRef, dropRef, idsIn, listOf, mint, refOf, setRef } from '@canvas/study/elements.ts';
import { defaultSizeFor, mintTyped } from '@canvas/study/prototype.ts';
import { deleteElements as removeFromScene } from '@canvas/study/remove.ts';
import { giveStore, isStoreReference, referencesTo, settleStores, storeNamed, storeOf } from '@canvas/study/stores.ts';
import type {
  Bounds,
  Drawable,
  ElementColors,
  Point,
  RootElement,
  Scene,
  SceneEdge,
  SceneElement,
  SceneNode,
} from '@canvas/study/scene.ts';
import { isRootElement } from '@canvas/study/scene.ts';
import { changeRoot } from '@canvas/study/root.ts';
import {
  boundsOf,
  COLLAPSED_POOL_HEIGHT,
  COLLAPSED_SIZE,
  CONTENT_PADDING,
  contentsOf,
  crossingEdgesOf,
  EXPANDED_SIZE,
  frameAround,
  incidentEdgesOf,
  isHidden,
  withDescendants,
} from '@canvas/study/tree.ts';
import { cropPoint, isExpandable } from '@core/document/outline.ts';
import { samePoints } from '@canvas/study/edit.ts';
import { copyPoints } from '@canvas/study/geometry.ts';
import { orthogonalize, rerouteEdge } from '@canvas/study/orthogonal.ts';
import { containerFor } from '@canvas/study/rules.ts';


export interface PartialBounds {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

export interface FlowContainer {
  /** The element that files the element (`bpmn:Process`, `bpmn:SubProcess`, `bpmn:Collaboration`). */
  owner: Element;
  lane?: Element;
}

/** A group defers to its container; a lane lists by reference and defers to its pool; a pool files into its process. */
function flowContainerOf(scene: Scene, parent: SceneNode | undefined): FlowContainer {
  let lane: Element | undefined;
  let node = containerFor(parent) as SceneNode | undefined;
  const guard = new Set<SceneNode>();
  while (node && node.type === BPMN.Lane && !guard.has(node)) {
    guard.add(node);
    lane ??= node.element;
    node = containerFor(node.parent) as SceneNode | undefined;
  }
  let owner = node ? node.element : scene.root;
  if (node?.type === BPMN.Participant) owner = refOf(scene.model, node.element, 'processRef') ?? owner;
  return lane ? { owner, lane } : { owner };
}

function containmentPropertyFor(type: string): 'participants' | 'artifacts' | 'flowElements' {
  if (type === BPMN.Participant) return 'participants';
  if (isBpmnSubtypeOf(type, BPMN.Artifact)) return 'artifacts';
  return 'flowElements';
}

const PARTICIPANT_PADDING = { horizontal: 20, vertical: 20, band: 30 };

function participantBoundsAround(dropped: Bounds, contents: readonly SceneElement[]): Bounds {
  const box = boundsOf(contents);
  if (!box) return dropped;
  const width = Math.max(dropped.width, box.width + PARTICIPANT_PADDING.horizontal * 2 + PARTICIPANT_PADDING.band);
  const height = Math.max(dropped.height, box.height + PARTICIPANT_PADDING.vertical * 2);
  return {
    x: box.x - PARTICIPANT_PADDING.horizontal - PARTICIPANT_PADDING.band,
    y: box.y + box.height / 2 - height / 2,
    width,
    height,
  };
}

/** The collaboration a message flow between `ends` belongs to: the one holding the pool either end sits in. */
function collaborationOf(scene: Scene, ...ends: (SceneNode | SceneEdge)[]): Element | undefined {
  for (const end of ends) {
    let node: SceneNode | undefined = end.kind === 'node' ? end : undefined;
    while (node && node.type !== BPMN.Participant) node = node.parent;
    const owner = node && scene.model.parentOf(node.element);
    if (owner && scene.model.host(owner) === BPMN.Collaboration) return owner;
  }
  return undefined;
}

/** Filed with its source, or with its target when the source is at the top level. */
function flowHolderOf(scene: Scene, source: SceneNode | SceneEdge | undefined, target: SceneNode | undefined): Element {
  return flowContainerOf(scene, source?.parent ?? target?.parent).owner;
}

/** A step is listed only by the lane it is drawn in. */
function unlist(model: StudyModel, element: Element, kept: ReadonlySet<Element> = new Set()): void {
  for (const lane of model.all()) if (model.host(lane) === BPMN.Lane && !kept.has(lane)) dropRef(lane, 'flowNodeRef', element);
}

/** Whether `element` sees `data`: what holds the data holds it, or holds a container around it. */
function sees(model: StudyModel, element: Element, data: Element): boolean {
  const where = model.parentOf(data);
  for (let at = model.parentOf(element); at; at = model.parentOf(at)) if (at === where) return true;
  return false;
}

/** The shapes a lane holds, in it and in the lanes inside it; none for any other shape. */
function laneContentsOf(node: SceneNode): SceneNode[] {
  if (node.type !== BPMN.Lane) return [];
  return node.children.flatMap((child) => (child.kind !== 'node' ? [] : child.type === BPMN.Lane ? laneContentsOf(child) : [child]));
}

function dockConnectedEdges(node: SceneNode, dx: number, dy: number): SceneEdge[] {
  if (dx === 0 && dy === 0) return [];
  const affected = new Set<SceneEdge>();
  const shift = (edge: SceneEdge, i: number): void => {
    const w = edge.waypoints[i];
    edge.waypoints[i] = { x: w.x + dx, y: w.y + dy };
    affected.add(edge);
  };
  for (const edge of node.outgoing) if (edge.waypoints.length > 0) shift(edge, 0);
  for (const edge of node.incoming) if (edge.waypoints.length > 0) shift(edge, edge.waypoints.length - 1);
  return [...affected];
}

/** Bent routes keep their bends; a straight one is routed afresh. */
function redockToOutline(node: SceneNode): SceneEdge[] {
  const changed: SceneEdge[] = [];
  for (const edge of incidentEdgesOf(node)) {
    const before = copyPoints(edge.waypoints);
    if (edge.waypoints.length <= 2) {
      rerouteEdge(edge);
    } else {
      const points = copyPoints(edge.waypoints);
      const last = points.length - 1;
      if (edge.source === node) points[0] = cropPoint(node, points[1]);
      if (edge.target === node) points[last] = cropPoint(node, points[last - 1]);
      edge.waypoints = orthogonalize(points);
    }
    if (!samePoints(before, edge.waypoints)) changed.push(edge);
  }
  return changed;
}

/** Pinned captions move too; the rest follow their owners at commit. */
function translateElements(elements: Iterable<SceneElement>, dx: number, dy: number): void {
  if (dx === 0 && dy === 0) return;
  for (const element of elements) {
    if (element.kind === 'node') {
      element.x += dx;
      element.y += dy;
    } else if (element.kind === 'edge') {
      element.waypoints = element.waypoints.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    } else {
      continue;
    }
    const label = element.label;
    if (label?.pinned) {
      label.x += dx;
      label.y += dy;
    }
  }
}

function unlinkFromTree(scene: Scene, element: Drawable): void {
  const siblings = element.parent?.children ?? scene.children;
  const at = siblings.indexOf(element);
  if (at >= 0) siblings.splice(at, 1);
}

function linkIntoTree(scene: Scene, element: Drawable, parent: SceneNode | undefined): void {
  element.parent = parent;
  (parent?.children ?? scene.children).push(element);
  if (element.label) element.label.parent = parent;
}

export interface AddShapeSpec {
  type: string;
  bounds: Bounds;
  /** The element to draw, when it is made already (a template's root). */
  element?: Element;
  attrs?: Record<string, unknown>;
  extensionType?: string;
  parent?: SceneNode;
  /** A container drawn open or closed; a pool drawn closed is BPMN's black box, and depicts no process. */
  isExpanded?: boolean;
  /** Host activity for a boundary event. */
  attachTo?: SceneNode;
  id?: string;
}

export interface AddConnectionSpec {
  type: string;
  /** A connection is a legal source for one case: an association off a sequence flow. */
  source: SceneNode | SceneEdge;
  target: SceneNode;
  waypoints?: Point[];
  element?: Element;
  id?: string;
}

export interface ReconnectEnds {
  source?: SceneNode;
  target?: SceneNode;
}

/** What a view draws and a listener hears. */
export interface Commit {
  added: Drawable[];
  /** The root element too when the diagram's own properties changed. */
  changed: (SceneElement | RootElement)[];
  removed: Drawable[];
}

interface OpenCommit {
  added: Set<Drawable>;
  changed: Set<SceneElement | RootElement>;
  removed: Set<Drawable>;
}

export class Mutator {
  readonly ids: IdGenerator;
  private readonly scene: Scene;
  private readonly onCommit: (commit: Commit) => void;
  private open?: OpenCommit;

  constructor(scene: Scene, onCommit: (commit: Commit) => void) {
    this.scene = scene;
    this.onCommit = onCommit;
    this.ids = IdGenerator.fromModel(scene.model);
    for (const id of scene.elementsById.keys()) this.ids.claim(id);
  }

  /** One revision, drawing pass, announcement and undo step; a nested batch joins it, and what was written before a throw commits. */
  batch<T>(edit: () => T): T {
    if (this.open) return edit();
    const open: OpenCommit = { added: new Set(), changed: new Set(), removed: new Set() };
    this.open = open;
    try {
      return edit();
    } finally {
      this.open = undefined;
      this.close(open);
    }
  }

  /** Joins the open commit, or is a commit of its own. */
  commit(changed: Iterable<SceneElement | RootElement>, added: Iterable<Drawable> = [], removed: Iterable<Drawable> = []): void {
    this.batch(() => {
      const open = this.open!;
      for (const element of added) open.added.add(element);
      for (const element of changed) open.changed.add(element);
      for (const element of removed) open.removed.add(element);
    });
  }

  /** An element added and removed in one commit was never there; one added is not also changed. */
  private close({ added, changed, removed }: OpenCommit): void {
    for (const element of removed) {
      if (added.delete(element)) removed.delete(element);
      changed.delete(element);
    }
    for (const element of added) changed.delete(element);
    if (added.size + changed.size + removed.size === 0) return;
    // Captions keep step with their owners, drawn or not.
    for (const element of [...added, ...changed]) if (!isRootElement(element) && element.kind !== 'label') syncLabel(this.scene, element);
    this.scene.revision += 1;
    this.onCommit({ added: [...added], changed: [...changed], removed: [...removed] });
  }

  // --- geometry ---------------------------------------------------------------

  setNodeBounds(node: SceneNode, bounds: PartialBounds): void {
    this.commit([node, ...this.applyBounds(node, bounds)]);
  }

  /** A pinned caption and the docking waypoints move along. */
  private applyBounds(node: SceneNode, bounds: PartialBounds): SceneEdge[] {
    const oldX = node.x;
    const oldY = node.y;
    const oldCx = node.x + node.width / 2;
    const oldCy = node.y + node.height / 2;
    if (bounds.x !== undefined) node.x = bounds.x;
    if (bounds.y !== undefined) node.y = bounds.y;
    if (bounds.width !== undefined) node.width = Math.max(0, bounds.width);
    if (bounds.height !== undefined) node.height = Math.max(0, bounds.height);
    const label = node.label;
    if (label?.pinned) {
      label.x += node.x + node.width / 2 - oldCx;
      label.y += node.y + node.height / 2 - oldCy;
    }
    return dockConnectedEdges(node, node.x - oldX, node.y - oldY);
  }

  setEdgeWaypoints(edge: SceneEdge, points: Point[]): void {
    edge.waypoints = copyPoints(points);
    this.commit([edge]);
  }

  // --- expand / collapse ------------------------------------------------------

  /** Expanding first moves contents placed while it was closed into the frame; incident and crossing edges re-dock. */
  setExpanded(node: SceneNode, expanded: boolean): void {
    if (node.type === BPMN.Participant) return this.setPoolExpanded(node, expanded);
    if (!isExpandable(node.type) || (node.isExpanded !== false) === expanded) return;
    node.isExpanded = expanded;
    const contents = contentsOf(node);
    let bounds: Bounds = { x: node.x, y: node.y, ...COLLAPSED_SIZE };
    if (expanded) {
      bounds = { x: node.x, y: node.y, ...EXPANDED_SIZE };
      // The frame goes round what it shows: not what a closed container in it holds, nor a flow that leaves it.
      const leaving = new Set<SceneElement>(crossingEdgesOf(node));
      const shown = contents.filter((element) => !isHidden(element, node) && !leaving.has(element));
      const box = boundsOf(shown);
      if (box) {
        const inside = box.x >= node.x && box.y >= node.y
          && box.x + box.width <= node.x + node.width && box.y + box.height <= node.y + node.height;
        if (!inside) {
          translateElements(contents, node.x + CONTENT_PADDING.left - box.x, node.y + CONTENT_PADDING.top - box.y);
        }
        bounds = frameAround(node, boundsOf(shown) ?? box);
      }
    }
    const moved = this.applyBounds(node, bounds);
    const redocked = [...redockToOutline(node)];
    for (const edge of crossingEdgesOf(node)) if (rerouteEdge(edge)) redocked.push(edge);
    // The contents change too: they are shown or hidden, and may have moved into the frame.
    this.commit([node, ...new Set([...moved, ...redocked]), ...contents]);
  }

  /** Open, a pool holds its actor's flow and so gets a process; closed, it is BPMN's black box and an empty process goes. */
  private setPoolExpanded(node: SceneNode, expanded: boolean): void {
    if ((node.isExpanded !== false) === expanded) return;
    node.isExpanded = expanded;
    if (expanded) this.processOf(node.element);
    else this.releaseEmptyProcess(node.element);
    const size = defaultSizeFor(BPMN.Participant);
    const bounds = expanded
      ? { x: node.x, y: node.y, width: Math.max(node.width, size.width), height: size.height }
      : { x: node.x, y: node.y, width: node.width, height: COLLAPSED_POOL_HEIGHT };
    this.commit([node, ...new Set([...this.applyBounds(node, bounds), ...redockToOutline(node)])]);
  }

  /** Stop `pool` depicting its process when that holds nothing; the process goes too unless another pool depicts it. */
  private releaseEmptyProcess(pool: Element): void {
    const { model } = this.scene;
    const process = refOf(model, pool, 'processRef');
    if (!process || process === this.scene.root) return;
    if (['flowElements', 'laneSets', 'artifacts', 'properties'].some((key) => listOf(process, key).length > 0)) return;
    delete pool.processRef;
    const depicted = [...model.all()].some((other) => model.host(other) === BPMN.Participant && idsIn(other.processRef)[0] === process.id);
    if (!depicted) model.unfile(process);
  }

  // --- names and choreography bands -------------------------------------------

  /** An unchanged name commits nothing; an empty one clears it. A data store reference's names its store. */
  setName(element: Drawable, name: string): void {
    const store = storeOf(this.scene.model, element.element);
    if (store) {
      this.nameStore(store, name);
      return;
    }
    const target = element.element;
    const current = target.name;
    if ((typeof current === 'string' ? current : '') === name) return;
    if (name) target.name = name;
    else delete target.name;
    syncLabel(this.scene, element);
    this.commit([element]);
  }

  /** Every reference shows it by that name, and none keeps one of its own. */
  nameStore(store: Element, name: string): void {
    const references = referencesTo(this.scene.model, store);
    if ((typeof store.name === 'string' ? store.name : '') === name && references.every((reference) => reference.name === undefined)) return;
    if (name) store.name = name;
    else delete store.name;
    const drawn: Drawable[] = [];
    for (const reference of references) {
      delete reference.name;
      const node = this.scene.elementsById.get(reference.id!);
      if (node?.kind !== 'node') continue;
      syncLabel(this.scene, node);
      drawn.push(node);
    }
    this.commit(drawn);
  }

  setBandName(node: SceneNode, band: ParticipantBand, name: string): void {
    if (!isChoreographyTask(node)) return;
    const write = applyBandName(this.scene.model, node, band, name, this.ids);
    if (write && (write.renamed || write.minted)) this.commit(tasksReferencing(this.scene, write.participant, node));
  }

  // --- colour -------------------------------------------------------------------

  /** An omitted field is left alone, a falsy one clears; a connection takes a stroke only. */
  setColor(elements: readonly SceneElement[], colors: ElementColors): void {
    const patch = normalizeColors(colors);
    const changed: SceneElement[] = [];
    for (const element of elements) {
      const target = element.kind === 'label' ? element.owner : element;
      if (changed.includes(target)) continue;
      let touched = false;
      if ('stroke' in patch && target.stroke !== (patch.stroke ?? undefined)) {
        target.stroke = patch.stroke ?? undefined;
        touched = true;
      }
      if ('fill' in patch && target.kind === 'node' && target.fill !== (patch.fill ?? undefined)) {
        target.fill = patch.fill ?? undefined;
        touched = true;
      }
      if (touched) changed.push(target);
    }
    this.commit(changed);
  }

  /** A label restyles its owner; an omitted field is left alone, a falsy one clears. */
  setFont(elements: readonly SceneElement[], patch: FontPatch): void {
    const changed: SceneElement[] = [];
    for (const element of elements) {
      const target = element.kind === 'label' ? element.owner : element;
      if (changed.includes(target)) continue;
      const next = mergeFont(target.font, patch);
      if (formatFont(next) === formatFont(target.font)) continue;
      target.font = next;
      changed.push(target);
    }
    this.commit(changed);
  }

  // --- deletion -----------------------------------------------------------------

  deleteElements(elements: readonly SceneElement[]): void {
    const result = removeFromScene(this.scene, elements, this.ids);
    settleStores(this.scene.model, result.removed.map((removed) => storeOf(this.scene.model, removed.element)).filter((store) => !!store));
    this.commit(result.rootChanged ? [...result.changed, this.scene.rootElement] : result.changed, [], result.removed);
  }

  // --- containment --------------------------------------------------------------

  /** Contents come along; `undefined` means the root. */
  reparent(nodes: readonly SceneNode[], parent?: SceneNode): void {
    const scene = this.scene;
    const changed: Drawable[] = [];
    for (const node of nodes) {
      if (node === parent || (node.parent ?? undefined) === parent) continue;
      const from = flowContainerOf(scene, node.parent);
      const to = this.holderFor(parent);
      const element = node.element;
      const holder = scene.model.unfile(element)?.parent;
      unlist(scene.model, element);
      this.fileElement(element, node.type, to);
      if (to.lane && isBpmnSubtypeOf(node.type, BPMN.FlowNode)) addRef(to.lane, 'flowNodeRef', element);
      // A lane set left empty goes, as on a deletion (study/remove.ts).
      if (holder && scene.model.host(holder) === BPMN.LaneSet && listOf(holder, 'lanes').length === 0) scene.model.unfile(holder);
      unlinkFromTree(scene, node);
      linkIntoTree(scene, node, parent);
      changed.push(node);
      // A lane takes the shapes in it, and in the lanes inside it, along: listed by those lanes alone, and filed where it goes.
      const lanes = new Set(withDescendants([node]).filter((inner) => inner.type === BPMN.Lane).map((inner) => inner.element));
      for (const content of laneContentsOf(node)) {
        unlist(scene.model, content.element, lanes);
        if (to.owner === from.owner) continue;
        scene.model.unfile(content.element);
        this.fileElement(content.element, content.type, { owner: to.owner });
        changed.push(content);
      }
    }
    if (changed.length === 0) return;
    // Data moved, in a shape that moves or by itself, names a data object it sees where it lands.
    const moved = withDescendants(changed.filter((el): el is SceneNode => el.kind === 'node'));
    this.carryData(moved.filter((node) => node.type === BPMN.DataObjectReference).map((node) => node.element));
    settleStores(scene.model, moved.map((node) => storeOf(scene.model, node.element)).filter((store) => !!store));

    // Drawn in the container both ends share, else at the root; filed as connecting its ends would file it, so a
    // flow between two lanes stays in the pool's process.
    const edges = new Set<SceneEdge>();
    for (const el of changed) if (el.kind === 'node') for (const edge of incidentEdgesOf(el)) edges.add(edge);
    for (const edge of edges) {
      const next = edge.source && edge.source.parent === edge.target?.parent ? edge.source.parent : undefined;
      // A message flow stays in the collaboration, a data association on its activity.
      const holder = edge.type === BPMN.SequenceFlow || edge.type === BPMN.Association ? flowHolderOf(scene, edge.source, edge.target) : undefined;
      const refile = !!holder && scene.model.parentOf(edge.element) !== holder;
      const relink = (edge.parent ?? undefined) !== next;
      if (!refile && !relink) continue;
      if (holder && refile) {
        scene.model.unfile(edge.element);
        this.fileElement(edge.element, edge.type, { owner: holder });
      }
      if (relink) {
        unlinkFromTree(scene, edge);
        linkIntoTree(scene, edge, next);
      }
      changed.push(edge);
    }
    this.commit(changed);
  }

  /** A moved reference must see its data object: the object moves along if nothing left behind names it, else is copied. */
  private carryData(references: readonly Element[]): void {
    const { model } = this.scene;
    const unseen = new Map<Element, Element[]>();
    for (const reference of references) {
      const data = refOf(model, reference, 'dataObjectRef');
      if (data && !sees(model, reference, data)) unseen.set(data, [...(unseen.get(data) ?? []), reference]);
    }
    for (const [data, moved] of unseen) {
      const holder = model.parentOf(moved[0])!;
      const named = [...model.all()].some((other) => !moved.includes(other) && idsIn(other.dataObjectRef).includes(data.id!));
      if (!named) {
        model.unfile(data);
        model.file(data, holder, 'flowElements');
        continue;
      }
      const own = mint(BPMN.DataObject, { id: this.ids.next(BPMN.DataObject) });
      for (const key of ['name', 'itemSubjectRef', 'isCollection']) if (data[key] !== undefined) own[key] = data[key];
      model.file(own, holder, 'flowElements');
      for (const reference of moved) setRef(model, reference, 'dataObjectRef', own);
    }
  }

  // --- creation -----------------------------------------------------------------

  /** Minted from `spec` unless it hands one in; its id claimed. */
  private elementFor(spec: Pick<AddShapeSpec, 'type' | 'element' | 'attrs' | 'extensionType' | 'id'>): { element: Element; type: string; id: string } {
    const { model } = this.scene;
    const element = spec.element ?? mintTyped(model, spec.type, { ...(spec.attrs ?? {}) }, spec.extensionType);
    if (spec.element && spec.attrs) Object.assign(element, spec.attrs);
    const type = model.host(element);
    const id = spec.id ?? (typeof element.id === 'string' && element.id ? element.id : this.ids.next(spec.extensionType ?? type));
    element.id = id;
    this.ids.claim(id);
    return { element, type, id };
  }

  addShape(spec: AddShapeSpec): SceneNode {
    const scene = this.scene;
    const { element, type, id } = this.elementFor(spec);

    const parentNode = spec.attachTo ? spec.attachTo.parent : spec.parent;
    if (spec.attachTo) setRef(scene.model, element, 'attachedToRef', spec.attachTo.element);

    // The first pool dropped on a process root promotes the root to a collaboration.
    const promotion = type === BPMN.Participant && !parentNode
      ? this.promoteRootToCollaboration(element, spec.bounds)
      : undefined;
    const bounds = promotion?.bounds ?? spec.bounds;

    // An element the study files already (an actor a band declared) stays where it is; a pool drawn closed depicts no process.
    const { owner, lane } = this.holderFor(parentNode);
    if (!scene.model.holderOf(element)) this.fileElement(element, type, { owner, lane }, spec.isExpanded === false);
    if (lane && isBpmnSubtypeOf(type, BPMN.FlowNode)) addRef(lane, 'flowNodeRef', element);
    giveStore(scene.model, this.ids, element);

    const node: SceneNode = {
      id,
      kind: 'node',
      type,
      element,
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      children: [],
      incoming: [],
      outgoing: [],
    };
    if (spec.isExpanded !== undefined) node.isExpanded = spec.isExpanded;
    linkIntoTree(scene, node, parentNode);
    if (promotion) {
      for (const child of promotion.adopt) {
        unlinkFromTree(scene, child);
        linkIntoTree(scene, child, node);
      }
    }
    scene.elementsById.set(id, node);
    syncLabel(scene, node);
    this.commit(promotion ? [scene.rootElement, ...promotion.adopt] : [], [node]);
    return node;
  }

  /** A paste: its top level is filed in `parent`, the rest where it was; its other roots (a group's category) join the study. */
  graft(fragment: Scene, parent: SceneNode | undefined, by: Point): void {
    const scene = this.scene;
    const { model } = scene;
    const { owner, lane } = this.holderFor(parent);
    const added: Drawable[] = [];
    const collect = (element: SceneElement): void => {
      if (element.kind === 'label') return;
      added.push(element);
      if (element.kind === 'node') element.children.forEach(collect);
    };
    const top = [...fragment.rootElement.children];
    top.forEach(collect);
    for (const element of fragment.elementsById.values()) {
      if (element.kind === 'edge') element.waypoints = element.waypoints.map((p) => ({ x: p.x + by.x, y: p.y + by.y }));
      else {
        element.x += by.x;
        element.y += by.y;
      }
      scene.elementsById.set(element.id, element);
      if (element.kind !== 'label') this.ids.claim(element.id);
    }
    for (const element of top) {
      if (element.kind === 'label') continue;
      linkIntoTree(scene, element, parent);
      // A data association stays filed on its activity.
      if (isDataAssociationType(element.type)) continue;
      fragment.model.unfile(element.element);
      model.file(element.element, owner, containmentPropertyFor(element.type));
      if (lane && element.kind === 'node' && isBpmnSubtypeOf(element.type, BPMN.FlowNode)) addRef(lane, 'flowNodeRef', element.element);
    }
    // A pasted data store of a name the study has is that store.
    const named = new Map<string, Element>();
    for (const root of [...fragment.model.study.roots]) {
      if (root === fragment.root) continue;
      fragment.model.unfile(root);
      const held = model.host(root) === BPMN.DataStore && typeof root.name === 'string' && root.name ? storeNamed(model, root.name) : undefined;
      if (held) named.set(root.id!, held);
      else model.file(root, undefined);
    }
    for (const element of added) element.element = model.get(element.id) ?? element.element;
    const references = added.map((element) => element.element).filter((element) => isStoreReference(model, element));
    for (const reference of references) {
      const held = named.get(idsIn(reference.dataStoreRef)[0]);
      if (held) reference.dataStoreRef = held.id!;
      giveStore(model, this.ids, reference);
    }
    settleStores(model, references.map((reference) => storeOf(model, reference)).filter((store) => !!store));
    this.commit([], added);
  }

  addConnection(spec: AddConnectionSpec): SceneEdge {
    const scene = this.scene;
    const { model } = scene;
    const { element, type, id } = this.elementFor(spec);

    const dataEnds = isDataAssociationType(type) && spec.source.kind === 'node'
      ? dataAssociationEnds(model, spec.source, spec.target)
      : undefined;
    if (isDataAssociationType(type) && !dataEnds) {
      throw new Error(`${type} is not valid between ${spec.source.type} and ${spec.target.type}`);
    }
    if (dataEnds) {
      wireDataAssociation(model, element, dataEnds, this.ids);
    } else {
      setRef(model, element, 'sourceRef', spec.source.element);
      setRef(model, element, 'targetRef', spec.target.element);
      // A flow's ends say it is one of theirs once it is filed; a list either keeps of its own goes stale.
      if (isBpmnSubtypeOf(type, BPMN.SequenceFlow)) {
        delete spec.source.element.outgoing;
        delete spec.target.element.incoming;
      }
      this.fileConnection(element, type, spec.source, spec.target);
    }

    const edge: SceneEdge = {
      id,
      kind: 'edge',
      type,
      element,
      waypoints: copyPoints(spec.waypoints ?? []),
      ...(spec.source.kind === 'node' ? { source: spec.source } : {}),
      target: spec.target,
    };
    if (spec.source.kind === 'node') spec.source.outgoing.push(edge);
    spec.target.incoming.push(edge);
    const parentNode = spec.source.parent && spec.source.parent === spec.target.parent ? spec.source.parent : undefined;
    linkIntoTree(scene, edge, parentNode);
    scene.elementsById.set(id, edge);
    syncLabel(scene, edge);
    this.commit([spec.source, spec.target], [edge]);
    return edge;
  }

  /** Rewrites the references; `waypoints` replaces the route. */
  reconnect(edge: SceneEdge, ends: ReconnectEnds, waypoints?: Point[]): void {
    const changed = new Set<SceneElement>([edge]);
    const isSequenceFlow = isBpmnSubtypeOf(edge.type, BPMN.SequenceFlow);
    // A data association's references are its wiring on the activity, not its two drawn ends.
    const isDataAssociation = isDataAssociationType(edge.type);
    const moves = (ends.source && ends.source !== edge.source) || (ends.target && ends.target !== edge.target);
    if (isDataAssociation && moves) this.rewireDataAssociation(edge, ends.source ?? edge.source, ends.target ?? edge.target);
    const { model } = this.scene;
    for (const [end, list, ref] of [['source', 'outgoing', 'sourceRef'], ['target', 'incoming', 'targetRef']] as const) {
      const next = ends[end];
      const previous = edge[end];
      if (!next || next === previous) continue;
      if (previous) {
        previous[list] = previous[list].filter((e) => e !== edge);
        if (isSequenceFlow) delete previous.element[list];
      }
      edge[end] = next;
      if (!next[list].includes(edge)) next[list].push(edge);
      if (!isDataAssociation) setRef(model, edge.element, ref, next.element);
      if (isSequenceFlow) delete next.element[list];
      if (previous) changed.add(previous);
      changed.add(next);
    }
    if (waypoints) edge.waypoints = copyPoints(waypoints);
    this.commit(changed);
  }


  /** Free its slot in the old activity's `ioSpecification`, as a removal does, then wire it as {@link addConnection} would. */
  private rewireDataAssociation(edge: SceneEdge, source: SceneNode | undefined, target: SceneNode | undefined): void {
    const { model } = this.scene;
    const next = dataAssociationEnds(model, source, target);
    if (!next) throw new Error(`${edge.type} is not valid between ${source?.type} and ${target?.type}`);
    const association = edge.element;
    const owner = activityOf(model, association);
    pruneDataAssociation(model, association, owner);
    delete association.sourceRef;
    delete association.targetRef;
    if (owner) model.unfile(association);
    wireDataAssociation(model, association, next, this.ids);
  }

  // --- filing -------------------------------------------------------------------

  private fileElement(element: Element, type: string, { owner, lane }: FlowContainer, blackBox = false): void {
    const { model } = this.scene;
    if (type === BPMN.Lane) {
      model.file(element, this.laneSetIn(lane ?? owner), 'lanes');
      return;
    }
    if (type === BPMN.Participant && !blackBox) this.processOf(element);
    model.file(element, owner, containmentPropertyFor(type));
  }

  /** The process `pool` depicts: a new one, a root of the study, when it depicts none. */
  private processOf(pool: Element): Element {
    const { model } = this.scene;
    const depicted = refOf(model, pool, 'processRef');
    if (depicted) return depicted;
    const process = mint(BPMN.Process, { id: this.ids.next(BPMN.Process), isExecutable: false });
    model.file(process, undefined);
    setRef(model, pool, 'processRef', process);
    return process;
  }

  /** As {@link flowContainerOf}, but a pool that depicts no process is given one. */
  private holderFor(parent: SceneNode | undefined): FlowContainer {
    const container = flowContainerOf(this.scene, parent);
    if (this.scene.model.host(container.owner) !== BPMN.Participant) return container;
    return { ...container, owner: this.processOf(container.owner) };
  }

  /** The collaboration becomes the root (`root.ts`) and the new pool depicts the process; removing the last pool undoes it. */
  private promoteRootToCollaboration(participant: Element, dropped: Bounds): { bounds: Bounds; adopt: Drawable[] } | undefined {
    const scene = this.scene;
    const { model } = scene;
    const process = scene.root;
    if (model.host(process) !== BPMN.Process) return undefined;
    const held = model.study.roots.find((root) => model.host(root) === BPMN.Collaboration);
    const collaboration = held ?? mint(BPMN.Collaboration);
    if (!held) model.file(collaboration, undefined);
    // The pool names the process by the id it has once the collaboration takes the study's.
    changeRoot(scene, process, collaboration, this.ids);
    setRef(model, participant, 'processRef', process);
    const adopt = scene.children.filter((child): child is Drawable => child.kind !== 'label' && !(child.kind === 'node' && child.type === BPMN.Participant));
    return { bounds: participantBoundsAround(dropped, adopt), adopt };
  }

  /** A lane dropped on a lane divides it, in its child lane set; else it joins the process's first. Made when missing. */
  private laneSetIn(holder: Element): Element {
    const { model } = this.scene;
    const divided = model.host(holder) === BPMN.Lane;
    const existing = divided ? holder.childLaneSet : listOf(holder, 'laneSets')[0];
    if (isElement(existing)) return existing;
    const laneSet = mint(BPMN.LaneSet, { id: this.ids.next(BPMN.LaneSet) });
    if (divided) {
      holder.childLaneSet = laneSet;
      model.indexUnder(laneSet, { parent: holder, key: 'childLaneSet' });
    } else {
      model.file(laneSet, holder, 'laneSets');
    }
    return laneSet;
  }

  private fileConnection(element: Element, type: string, source: SceneNode | SceneEdge, target: SceneNode): void {
    const { model } = this.scene;
    if (isBpmnSubtypeOf(type, BPMN.MessageFlow)) {
      const collaboration = collaborationOf(this.scene, source, target);
      if (collaboration) {
        model.file(element, collaboration, 'messageFlows');
        return;
      }
    }
    model.file(element, flowHolderOf(this.scene, source, target), containmentPropertyFor(type));
  }
}
