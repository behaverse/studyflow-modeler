import { BPMN } from '@core/constants.ts';

import { appendSpot } from '@canvas/study/autoplace.ts';
import { refused } from '@canvas/study/calls.ts';
import { Connect } from '@canvas/interaction/connect.ts';
import { Create } from '@canvas/interaction/create.ts';
import { boundsFor, draftOf, prototypeOf, type CreatePrototype, type NewElement } from '@canvas/study/prototype.ts';
import { DEFAULT_GRID_SIZE, Drag, snapTo, type Movable } from '@canvas/study/drag.ts';
import { freeMoveEnd } from '@canvas/study/edit.ts';
import { Gestures } from '@canvas/interaction/gestures.ts';
import { ZOOM_STEP } from '@canvas/interaction/pan.ts';
import { hitTest, obstaclesIn, type HitOptions } from '@canvas/study/hit.ts';
import { LabelEditing } from '@canvas/interaction/labelEditing.ts';
import { EDITING_MARKER, OUTLINE_OFFSET, Selection } from '@canvas/interaction/selection.ts';
import { studyInternals, type Study, type StudyResult } from '@canvas/study/Study.ts';
import { type Bounds, type Point, type Scene, type SceneEdge, type SceneElement, type SceneNode } from '@canvas/study/scene.ts';
import { shapeOf } from '@canvas/study/templates.ts';
import { boundsOf, isCollapsed, isHidden, zRankOf } from '@canvas/study/tree.ts';
import { categoryOf, isExpandable } from '@core/document/outline.ts';
import { edgeDashArray, ensureArrowMarkers, markerEndFor, previewEdge } from '@canvas/render/edges.ts';
import { Renderer, type RendererOptions } from '@canvas/render/renderer.ts';
import { append, create, remove } from '@canvas/render/svg.ts';
import { routableEnd, routeFor } from '@canvas/study/orthogonal.ts';
import { CONNECTION, type RuleElement, type Rules } from '@canvas/study/rules.ts';
import { Anchor } from '@canvas/view/anchor.ts';
import { Drawing } from '@canvas/view/drawing.ts';
import type { ViewContext } from '@canvas/view/context.ts';
import { Layers } from '@canvas/view/layers.ts';
import { enter, moves } from '@canvas/view/motion.ts';
import { injectCanvasStyles } from '@canvas/view/theme.ts';
import { Viewport, type Insets, type Viewbox } from '@canvas/view/viewport.ts';

export interface CanvasOptions extends RendererOptions {
  snapToGrid?: boolean;
  /** True by default; false makes a view to look at, which selects, pans and zooms. */
  editable?: boolean;
  /** How far the host's own UI reaches into the view from each edge, asked at each fit and reveal so they keep clear of it. */
  insets?: () => Insets;
}

export type { Insets };

export interface CanvasViewbox extends Viewbox {
  /** The drawn diagram's extent. */
  inner: Bounds;
  /** The container's size, in screen pixels. */
  outer: { width: number; height: number };
  /** The region of the diagram the view shows: the viewBox, widened to the view's own shape. */
  shown: Bounds;
}

const NOT_EDITABLE = refused('this view is not editable');

/** Unnamed, these say nothing, so their label editor opens on drop. */
const EDIT_ON_CREATE_TYPES = new Set<string>([
  BPMN.Task, BPMN.UserTask, BPMN.ServiceTask, BPMN.ScriptTask, BPMN.ManualTask, BPMN.SendTask,
  BPMN.ReceiveTask, BPMN.BusinessRuleTask, BPMN.TextAnnotation, BPMN.Group,
]);

/** The events a view announces, each by id; a host listens with `canvas.on(event, listener)`. */
export interface CanvasEvents {
  /** The selection changed: the ids now selected. */
  select: readonly string[];
  /** The container drilled into (`undefined`: the whole diagram); on a drill-down, and before reselecting after a load, undo or redo. */
  scope: string | undefined;
  /** The `a` key asked for the append menu, on the selection by id. */
  appendMenu: readonly string[];
  /** A double click on the background asked for the add menu, at this client point. */
  addMenu: Point;
  /** A press on a flow's + asked for the menu of steps to insert on it: the flow's id, and the point on screen. */
  insertMenu: { edge: string; at: Point };
  /** The camera moved, or the view changed its size: what the view shows now. */
  camera: CanvasViewbox;
}

/** What the canvas's own specs read behind the public API; the index does not export it. */
export interface CanvasInternals {
  readonly svg: SVGSVGElement;
  readonly labelEditing: LabelEditing;
  /** An element's `<g>`, as the view draws it. */
  graphics(id: string): SVGGElement | undefined;
  /** The element the view shows at `point`, in diagram coordinates. */
  hitTest(point: Point, options?: HitOptions): SceneElement | undefined;
}

const internals = new WeakMap<Canvas, CanvasInternals>();

export function canvasInternals(canvas: Canvas): CanvasInternals {
  return internals.get(canvas)!;
}

/** A view of a study, with its own selection, scope and camera; several may share one study. */
export class Canvas {
  readonly study: Study;
  private readonly create: Create;
  private readonly connect: Connect;
  private readonly container: HTMLElement;
  private readonly root: SVGSVGElement;
  private readonly layers: Layers;
  private readonly viewport: Viewport;
  private readonly renderer: Renderer;
  private readonly drawing: Drawing;
  private readonly listeners = new Map<keyof CanvasEvents, Set<(value: never) => void>>();
  /** The selection and its chrome: outlines, handles, bendpoints, markers. */
  private readonly selectionSet: Selection;
  private readonly labelEditing: LabelEditing;
  private readonly rules: Rules;
  private readonly gestures: Gestures;
  private readonly customLayers = new Map<string, SVGGElement>();
  private readonly stopListening: () => void;
  private snapToGrid: boolean;
  private isEditable: boolean;
  private readonly drag: Drag;
  private appendPreview?: SVGGElement;
  private resizeObserver?: ResizeObserver;
  private readonly anchoring: Anchor;
  private destroyed = false;

  /** Draw `study` in the container's own document, fitted, and follow its changes. */
  constructor(container: HTMLElement, study: Study, options: CanvasOptions = {}) {
    this.container = container;
    this.study = study;
    this.snapToGrid = options.snapToGrid ?? true;
    this.isEditable = options.editable ?? true;
    this.root = create(container.ownerDocument, 'svg', { class: 'sf-canvas', width: '100%', height: '100%', preserveAspectRatio: 'xMidYMid meet' }) as SVGSVGElement;
    this.root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    append(this.container, this.root);
    injectCanvasStyles(container.ownerDocument);
    this.layers = new Layers(this.root);
    ensureArrowMarkers(this.layers.defs);
    this.anchoring = new Anchor({
      container,
      outline: () => OUTLINE_OFFSET * this.viewport.zoom(),
      screenBox: (id) => this.screenBox(id),
      insets: options.insets,
    });
    this.viewport = new Viewport(this.root, this.container, () => this.cameraMoved(), options.insets);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.viewport.refitIfPending();
        this.cameraMoved();
      });
      this.resizeObserver.observe(this.container);
    }
    this.renderer = new Renderer(container.ownerDocument, options);
    this.rules = studyInternals(study).rules;
    this.selectionSet = new Selection({
      layer: this.layers.getLayer('selection'),
      getGraphics: (id) => this.renderer.graphicsById.get(id),
      onChange: (ids) => this.emit('select', ids),
      canResize: (target) => target.kind === 'label' || this.rules.canResize(target),
      canInsert: (edge) => this.isEditable && edge.type === BPMN.SequenceFlow && edge.source?.kind === 'node' && edge.target?.kind === 'node',
      resolve: (value) => this.resolveElement(value),
    });
    this.drawing = new Drawing(this.renderer, this.layers, this.selectionSet, () => this.scene);
    this.labelEditing = new LabelEditing({
      container: this.container,
      viewport: this.viewport,
      rename: (element, band, text) => this.study.rename({ id: element.id, name: text, ...(band === 'name' ? {} : { band }) }).ok,
      model: () => this.study.model,
      glyphReach: (node) => this.renderer.glyphs.glyphReach(node),
      restoreFocus: () => this.focus(),
      // While its text is edited in place, an element drops its outline and its drawn text: the caption, else its own.
      onEditing: (element, editing) => {
        const mark = editing ? this.selectionSet.addMarker.bind(this.selectionSet) : this.selectionSet.removeMarker.bind(this.selectionSet);
        mark(element.id, EDITING_MARKER);
        mark((element.label ?? element).id, 'sf-label-hidden');
      },
    });

    const view: ViewContext = {
      scene: () => this.scene,
      scope: () => this.scopeNode,
      rules: this.rules,
      viewport: this.viewport,
      overlays: this.layers.getLayer('overlays'),
      hitTest: (point, options) => this.hitTest(point, options),
      snap: (point) => this.snapPoint(point),
    };
    this.create = new Create({
      ...view,
      drop: (what, center, into) => {
        const made = this.made(this.study.add({ ...what, at: center, into: into?.id ?? this.scene.rootElement.id }));
        return made?.kind === 'node' ? made : undefined;
      },
      drawGhost: (prototype, bounds) => this.drawCreateGhost(prototype, bounds),
      markTarget: (target, allowed) => this.gestures.markDropTarget(target, allowed),
    });
    this.connect = new Connect({
      ...view,
      reconnect: (edge, end, node, waypoints) => this.study.reconnect({
        id: edge.id, ...(end === 'source' ? { from: node.id } : { to: node.id }), ...(waypoints ? { waypoints } : {}),
      }).ok,
      markTarget: (target, allowed) => this.gestures.markDropTarget(target, allowed),
      link: (source, target) => {
        const made = this.made(this.study.connect({ from: source.id, to: target.id }));
        return made?.kind === 'edge' ? made : undefined;
      },
    });
    this.drag = new Drag({
      ...view,
      settle: (changed, rehome) => studyInternals(this.study).settle(changed, rehome),
      redraw: (elements) => this.drawing.redraw(elements),
      snapToGrid: this.snapToGrid,
      obstacles: (moving) => obstaclesIn(this.scene, this.scopeNode, moving),
    });
    // The drawing takes the focus, so its keys reach the container's listeners and the host needs no tab stop.
    if (!this.root.hasAttribute('tabindex')) this.root.setAttribute('tabindex', '0');
    this.gestures = new Gestures(this, {
      ...view,
      create: this.create,
      connect: this.connect,
      drag: this.drag,
      movableSelection: () => this.movableSelection(),
      viewportCentre: () => this.viewportCentre(),
      placed: (node) => this.placed(node),
      moveEnd: (edge, end, point) => this.moveEnd(edge, end, point),
      nudgeSelection: (dx, dy) => this.nudgeSelection(dx, dy),
      appendMenu: (ids) => this.emit('appendMenu', ids),
      addMenu: (at) => this.emit('addMenu', at),
      insertMenu: (edge, at) => this.emit('insertMenu', { edge, at }),
      selection: this.selectionSet,
      gesture: (active) => this.anchoring.gesture(active),
      editable: () => this.isEditable,
      svg: this.root,
      labelEditing: this.labelEditing,
    });
    internals.set(this, {
      svg: this.root,
      labelEditing: this.labelEditing,
      graphics: (id) => this.renderer.graphicsById.get(id),
      hitTest: (point, options) => this.hitTest(point, options),
    });
    this.stopListening = study.on('change', (change) => {
      if (change.cause === 'load') this.drawStudy();
      else this.reconcile(change.cause === 'edit' ? change.changed : 'all');
    });
    this.drawStudy();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.gestures.destroy();
    this.stopListening();
    this.resizeObserver?.disconnect();
    this.labelEditing.cancel();
    this.clearAppendPreview();
    this.listeners.clear();
    this.layers.clear();
    this.customLayers.clear();
    this.renderer.graphicsById.clear();
    remove(this.root);
  }

  // --- the document ---------------------------------------------------------------

  private get scene(): Scene {
    return studyInternals(this.study).scene;
  }

  /** The renderer keeps the scope. */
  private get scopeNode(): SceneNode | undefined {
    return this.renderer.scope;
  }

  /** Draw afresh, as on opening: nothing selected, drilled into `scope` or nothing, fitted. */
  private drawStudy(scope?: SceneNode): void {
    this.resetInteraction();
    this.selectionSet.forget();
    this.renderer.scope = scope;
    this.appendPreview = undefined;
    this.layers.clear();
    this.renderer.renderScene(this.scene, this.layers.getLayer('elements'));
    this.fit();
    this.emit('scope', this.scope);
  }


  getContainer(): HTMLElement {
    return this.container;
  }

  /** Hear `event`; the returned function stops hearing it. */
  on<E extends keyof CanvasEvents>(event: E, listener: (value: CanvasEvents[E]) => void): () => void {
    const listeners = this.listeners.get(event) ?? new Set();
    listeners.add(listener as (value: never) => void);
    this.listeners.set(event, listeners);
    return () => {
      listeners.delete(listener as (value: never) => void);
    };
  }

  private emit<E extends keyof CanvasEvents>(event: E, value: CanvasEvents[E]): void {
    for (const listener of [...(this.listeners.get(event) ?? [])]) (listener as (value: CanvasEvents[E]) => void)(value);
  }

  /** The ids of the selected elements, captions among them: the same array until the selection changes. */
  get selection(): readonly string[] {
    return this.selectionSet.ids;
  }

  /** `null` selects nothing; an id the view holds nothing for is skipped. */
  select(ids: string | readonly string[] | null): void {
    this.selectionSet.select(ids);
  }

  // --- elements -------------------------------------------------------------------

  private all(): SceneElement[] {
    return [...this.scene.elementsById.values()];
  }

  /** By id, so a stale copy reads as the scene now holds it; the root reads as nothing. */
  private resolveElement(value: SceneElement | string): SceneElement | undefined {
    return this.scene.elementsById.get(typeof value === 'string' ? value : value.id);
  }

  // --- drill-down scope -------------------------------------------------------------

  /** The id of the container the view is drilled into; `undefined` while it shows the whole diagram. */
  get scope(): string | undefined {
    return this.scopeNode?.id;
  }

  /** Drill into a container, open or closed; `undefined` shows the whole diagram. False when nothing changes or `id` holds no contents. */
  setScope(id: string | undefined): boolean {
    const node = id === undefined ? undefined : this.scene.elementsById.get(id);
    if (id !== undefined && (node?.kind !== 'node' || !isExpandable(node.type))) return false;
    return this.showScope(node as SceneNode | undefined);
  }

  /** The root's id, then each container's on the way into the scope. */
  get scopePath(): string[] {
    const path: string[] = [];
    for (let p = this.scopeNode; p; p = p.parent) if (isExpandable(p.type)) path.unshift(p.id);
    return [this.scene.rootElement.id, ...path];
  }

  /** On the plane the view shows, and not folded inside a collapsed container. */
  draws(id: string): boolean {
    const element = this.scene.elementsById.get(id);
    return element !== undefined && !isHidden(element, this.scopeNode);
  }

  private showScope(node: SceneNode | undefined): boolean {
    if (this.scopeNode === node) return false;
    this.resetInteraction();
    this.renderer.scope = node;
    this.drawing.redraw(this.all());
    this.fit();
    this.emit('scope', this.scope);
    return true;
  }

  private resetInteraction(): void {
    this.gestures.cancel();
    this.labelEditing.cancel();
    this.selectionSet.clear();
    this.selectionSet.setHovered(undefined);
  }

  // --- view -------------------------------------------------------------------------

  /** The camera: the region shown and its scale (screen pixels per diagram unit). */
  get viewbox(): CanvasViewbox {
    const box = this.viewport.getViewbox();
    const drawable = this.all().filter((element) => element.kind !== 'label');
    return {
      ...box,
      inner: boundsOf(drawable) ?? { x: 0, y: 0, width: 0, height: 0 },
      outer: { width: this.container.clientWidth || box.width, height: this.container.clientHeight || box.height },
      shown: this.viewport.shown(),
    };
  }

  private cameraMoved(): void {
    this.anchoring.place();
    if (this.listeners.get('camera')?.size) this.emit('camera', this.viewbox);
  }

  /** Show `box`, in diagram coordinates. */
  setViewbox(box: Bounds): void {
    this.viewport.setViewbox(box);
  }

  /** True once it lands, false if another camera move stops it; `ms` defaults to the camera's pace, and reduced motion jumps. */
  glideTo(box: Bounds, ms?: number): Promise<boolean> {
    return this.viewport.glideTo(box, ms);
  }

  /** Glide to a scale, a step about the view's centre, or a fit of what it draws; returns the scale it lands on. */
  zoom(to: number | 'in' | 'out' | 'fit'): number {
    if (to === 'fit') return this.fit(true);
    const scale = this.viewport.destinedZoom();
    return this.viewport.zoom(to === 'in' ? scale * ZOOM_STEP : to === 'out' ? scale / ZOOM_STEP : to, undefined, true);
  }

  private fit(glide = false): number {
    const drawn = this.all().filter((element) => !isHidden(element, this.scopeNode));
    return this.viewport.fitBounds(boundsOf(drawn) ?? { x: 0, y: 0, width: 1000, height: 1000 }, 40, glide);
  }

  /** Glide to centre on `id`; false when the view draws nothing for it. */
  reveal(id: string): boolean {
    const element = this.scene.elementsById.get(id);
    if (!element || !this.draws(id)) return false;
    this.viewport.scrollToElement(element, true);
    return true;
  }

  /** In the page's pixels; nothing for what the view does not draw. */
  screenBox(id: string): Bounds | undefined {
    const element = this.scene.elementsById.get(id);
    const box = element && this.draws(id) ? boundsOf([element]) : undefined;
    return box && this.viewport.getAbsoluteBBox(box);
  }

  /**
   * Keep `el`, fixed to the page, beside the outline of `ids` (or below it, else over it), clear of `insets` and
   * following the camera; hidden during a gesture. `null` lets go.
   */
  anchor(el: HTMLElement, ids: readonly string[] | null, side: 'right' | 'below' = 'right'): void {
    this.anchoring.set(el, ids, side);
  }

  /**
   * `dimmed` fades and `error` glows red; any other marker is the class `sf-mark-<marker>` for the host's CSS. A mark
   * outlives redraws; `on` false clears it.
   */
  mark(ids: string | readonly string[], marker: string, on = true): void {
    for (const id of typeof ids === 'string' ? [ids] : ids) {
      if (!this.scene.elementsById.has(id)) continue;
      if (on) this.selectionSet.addMarker(id, `sf-mark-${marker}`);
      else this.selectionSet.removeMarker(id, `sf-mark-${marker}`);
    }
  }

  /** A host-owned `<g>` above the built-in layers, in diagram coordinates: created on first use, kept across loads. */
  layer(name: string, index = 0): SVGGElement {
    let layer = this.customLayers.get(name);
    if (!layer) {
      layer = create(this.root.ownerDocument, 'g', { class: `sf-layer sf-layer-${name}`, 'data-layer': name }) as SVGGElement;
      this.customLayers.set(name, layer);
    }
    if (!layer.parentNode) this.layers.attachCustom(layer, index);
    return layer;
  }

  focus(): void {
    const active = this.root.ownerDocument?.activeElement;
    if (active === this.root) return;
    (this.root as unknown as { focus?: (options?: FocusOptions) => void }).focus?.({ preventScroll: true });
  }

  setSnapToGrid(on: boolean): void {
    this.snapToGrid = on;
    this.drag.setSnapToGrid(on);
  }

  /** Whether a person may edit the study through this view. */
  get editable(): boolean {
    return this.isEditable;
  }

  /** Turning it off drops an edit under way. */
  setEditable(on: boolean): void {
    this.isEditable = on;
    if (on) return;
    this.gestures.cancel();
    this.labelEditing.cancel();
    this.clearAppendPreview();
  }

  private snapPoint(point: Point): Point {
    if (!this.snapToGrid) return { ...point };
    return { x: snapTo(point.x, DEFAULT_GRID_SIZE), y: snapTo(point.y, DEFAULT_GRID_SIZE) };
  }

  private viewportCentre(): Point {
    const box = this.viewport.getViewbox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  // --- drawing ----------------------------------------------------------------------

  /** Draw the scene over what is drawn, by id: the one path for an edit, an undo and a redo, keeping camera, selection and scope. */
  private reconcile(changed: readonly string[] | 'all'): void {
    const scene = this.scene;
    // An edit the study made by reading its document back holds another scene too.
    const replaced = changed === 'all' || this.renderer.drawing !== scene;
    if (replaced) {
      // Another scene: anything that points into the old one is dropped and found again by id.
      this.gestures.cancel();
      this.labelEditing.cancel();
      this.selectionSet.setHovered(undefined);
      this.renderer.adopt(scene);
      const scope = this.scopeNode && scene.elementsById.get(this.scopeNode.id);
      if (this.scopeNode && !(scope?.kind === 'node' && isExpandable(scope.type))) return this.drawStudy();
      this.renderer.scope = scope?.kind === 'node' ? scope : undefined;
    }
    const ids = replaced ? [...this.renderer.graphicsById.keys()] : changed;
    const before = moves(this.root) ? this.drawing.places(ids) : undefined;
    const gone = [...this.renderer.graphicsById.keys()].filter((id) => !scene.elementsById.has(id));
    if (gone.length > 0) this.eraseRemoved(gone);
    const redrawn = ids.flatMap((id) => (this.renderer.graphicsById.has(id) ? scene.elementsById.get(id) ?? [] : []));
    const fresh = [...scene.elementsById.values()]
      .filter((element) => !this.renderer.graphicsById.has(element.id) && !(element.kind === 'label' && this.renderer.graphicsById.has(element.owner.id)))
      .sort((a, b) => zRankOf(a) - zRankOf(b));
    for (const element of fresh) if (!this.renderer.graphicsById.has(element.id)) enter(this.drawing.mount(element));
    this.drawing.redraw(redrawn);
    if (replaced) {
      this.renderer.refreshJumps();
      // A host re-reads another scene: the scope first, then the selection, which re-selecting announces.
      this.emit('scope', this.scope);
      const selected = this.selectionSet.get().map((element) => element.id);
      if (selected.length > 0) this.selectionSet.select(selected);
    }
    if (before) this.drawing.showMoves(before, redrawn);
    this.drawing.restack();
    this.anchoring.place();
  }

  private eraseRemoved(removed: readonly string[]): void {
    const gone = new Set(removed);
    const session = this.labelEditing.getSession();
    if (session && gone.has(session.element.id)) this.labelEditing.cancel();
    const hovered = this.selectionSet.getHovered();
    if (hovered && gone.has(hovered.id)) this.selectionSet.setHovered(undefined);
    this.drawing.erase(removed);
  }

  private drawCreateGhost(prototype: CreatePrototype, bounds: Bounds): SVGElement | undefined {
    const ghost: SceneNode = {
      id: '',
      kind: 'node',
      type: prototype.type,
      element: prototype.element ?? { type: prototype.type },
      ...bounds,
      children: [],
      incoming: [],
      outgoing: [],
      ...(prototype.isExpanded !== undefined ? { isExpanded: prototype.isExpanded } : {}),
    };
    const g = this.renderer.drawShape(ghost);
    if (categoryOf(prototype.type) === 'annotation') {
      g.querySelector('path')?.setAttribute('d', `M0,0 L${bounds.width},0 L${bounds.width},${bounds.height} L0,${bounds.height} Z`);
    }
    g.removeAttribute('data-element-id');
    g.classList.add('sf-ghost');
    return g;
  }

  // --- hit-testing --------------------------------------------------------------------

  private hitTest(point: Point, options?: HitOptions): SceneElement | undefined {
    return hitTest(this.scene, point, { ...options, scope: this.scopeNode });
  }

  private movableSelection(): Movable[] {
    return this.selectionSet.get().filter((e): e is Movable => e.kind !== 'edge');
  }

  // --- create / connect ----------------------------------------------------------------

  /** Begin a create drag from the palette; `event` may originate outside the canvas. False for a template the catalog lacks. */
  startCreate(event: MouseEvent | undefined, what: NewElement): boolean {
    const shape = shapeOf(this.scene.model.metamodel.catalog, what);
    return this.isEditable && !!shape && this.gestures.startCreate(event, what, prototypeOf(shape, draftOf(this.scene.model, shape)));
  }

  /** Add `what` at the client point `at`, as a create drop there would, then select it and name it when task-like. False where it may not go. */
  addAt(what: NewElement, at: Point): boolean {
    const shape = shapeOf(this.scene.model.metamodel.catalog, what);
    if (!this.isEditable || !shape) return false;
    const node = this.create.place(what, prototypeOf(shape, draftOf(this.scene.model, shape)), this.viewport.toDiagram(at));
    if (node) this.placed(node);
    return !!node;
  }

  /** Select a new shape, and open its name when it is task-like and the view is visible. */
  private placed(node: SceneNode): void {
    this.selectionSet.select(node);
    const shown = this.container.checkVisibility?.({ visibilityProperty: true }) ?? true;
    if (shown && (EDIT_ON_CREATE_TYPES.has(node.type) || isCollapsed(node))) this.labelEditing.activate(node);
  }

  /** The element a study verb made, as the scene holds it. */
  private made(result: StudyResult): SceneElement | undefined {
    return result.id === undefined ? undefined : this.scene.elementsById.get(result.id);
  }

  /** `result`'s shape brought into view, selected, and named when task-like. */
  private shown(result: StudyResult): StudyResult {
    const made = this.made(result);
    if (made?.kind === 'node') {
      this.viewport.bringIntoView(made, undefined, true);
      this.placed(made);
    }
    return result;
  }

  /** Click-append: the study adds `what` after `from`, connected; the view shows and selects it, and names it when task-like. */
  append(from: string, what: NewElement): StudyResult {
    return this.isEditable ? this.shown(this.study.append({ ...what, from })) : NOT_EDITABLE;
  }

  /** Click-insert: the study puts `what` on the sequence flow `edge`; the view shows and selects it, and names it when task-like. */
  insert(edge: string, what: NewElement): StudyResult {
    return this.isEditable ? this.shown(this.study.insert({ ...what, into: edge })) : NOT_EDITABLE;
  }

  /** Draw a connection out of the shape `from` names, following the pointer until it lands. */
  startConnect(from: string, event?: MouseEvent): boolean {
    const source = this.scene.elementsById.get(from);
    return this.isEditable && source?.kind === 'node' && this.gestures.startConnect(source, event);
  }

  /** Ghost what appending `what` to `from` would add, where the click puts it; returns its bounds. */
  previewAppend(from: string, what: NewElement): Bounds | undefined {
    this.clearAppendPreview();
    const source = this.scene.elementsById.get(from);
    const shape = shapeOf(this.scene.model.metamodel.catalog, what);
    if (!this.isEditable || !source || source.kind === 'label' || !shape) return undefined;
    const prototype = prototypeOf(shape, draftOf(this.scene.model, shape));
    if (!this.rules.canAppendType(source, prototype.type)) return undefined;
    const bounds = boundsFor(prototype, appendSpot(this.scene, source, prototype, prototype.type));
    const preview = create(this.root.ownerDocument, 'g', { class: 'sf-preview sf-append-preview' }) as SVGGElement;
    const probe: RuleElement = { type: prototype.type, element: prototype.element, parent: source.parent };
    const spec = this.rules.canConnect(source, probe);
    const type = spec ? spec.type : CONNECTION.sequenceFlow;
    const line = previewEdge(this.root.ownerDocument, routeFor(type, routableEnd(source), { ...bounds, type: prototype.type }), 'sf-append-preview-line', {
      dash: edgeDashArray(type),
      markerEnd: markerEndFor(type),
    });
    if (line) append(preview, line);
    const ghost = this.drawCreateGhost(prototype, bounds);
    if (ghost) append(preview, ghost);
    append(this.layers.getLayer('overlays'), preview);
    this.appendPreview = preview;
    return bounds;
  }

  clearAppendPreview(): void {
    remove(this.appendPreview);
    this.appendPreview = undefined;
  }

  /** An end dropped clear of every shape, committed as the reconnect ghost drew it. */
  private moveEnd(edge: SceneEdge, end: 'source' | 'target', point: Point): void {
    this.study.reroute({ id: edge.id, waypoints: freeMoveEnd(edge.waypoints, end, this.snapPoint(point)) });
  }

  // --- edits --------------------------------------------------------------------------------


  private nudgeSelection(dx: number, dy: number): boolean {
    const { drag } = this;
    if (drag.isActive()) return false;
    const movable = this.movableSelection();
    if (movable.length === 0) return false;
    if (!drag.startMove(movable, { x: 0, y: 0 }, { snapToGrid: false, rerouteEdges: false })) return false;
    // A run of nudges of one selection is one undo step.
    const run = `nudge:${movable.map((element) => element.id).sort().join(',')}`;
    studyInternals(this.study).runAs(run, () => drag.end({ x: dx, y: dy }));
    return true;
  }

  /** Open the name of the element `id` names (without one, of the one selected) for typing. */
  editLabel(id?: string): boolean {
    const selected = this.selectionSet.get();
    const target = id === undefined ? (selected.length === 1 ? selected[0] : undefined) : this.scene.elementsById.get(id);
    return this.isEditable && !!target && this.labelEditing.activate(target);
  }

  selectAll(): boolean {
    const all = this.all().filter((element) => element.kind !== 'label' && !isHidden(element, this.scopeNode));
    if (all.length === 0) return false;
    this.selectionSet.select(all);
    return true;
  }

  /** Remove what is selected, as one edit (a caption clears the name it shows). */
  deleteSelection(): StudyResult {
    if (!this.isEditable) return NOT_EDITABLE;
    return this.study.remove({ ids: this.selectionSet.get().map((element) => element.id) });
  }
}
