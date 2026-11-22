/**
 * The canvas: a view of a study. Owns the SVG, the viewport, the renderer and the
 * interaction modules, and is the API the host talks to.
 */

import { BPMN } from '@core/constants.ts';

import { appendSpot } from '@canvas/study/autoplace.ts';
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
import { labelIdOf } from '@canvas/study/labels.ts';
import { studyInternals, type Study, type StudyResult } from '@canvas/study/Study.ts';
import { type Bounds, type Point, type Scene, type SceneEdge, type SceneElement, type SceneNode } from '@canvas/study/scene.ts';
import { shapeOf } from '@canvas/study/templates.ts';
import { boundsOf, isCollapsed, isHidden, zRankOf } from '@canvas/study/tree.ts';
import { categoryOf, isExpandable } from '@core/document/outline.ts';
import { edgeDashArray, ensureArrowMarkers, markerEndFor, previewEdge, Renderer, type RendererOptions } from '@canvas/render/renderer.ts';
import { append, create, remove, translation } from '@canvas/render/svg.ts';
import { routableEnd, routeFor } from '@canvas/study/orthogonal.ts';
import { CONNECTION, type RuleElement, type Rules } from '@canvas/study/rules.ts';
import { Layers } from '@canvas/view/layers.ts';
import { enter, follow, leave, moves, slide } from '@canvas/view/motion.ts';
import { injectCanvasStyles } from '@canvas/view/theme.ts';
import { Viewport, type Insets, type Viewbox } from '@canvas/view/viewport.ts';

export interface CanvasOptions extends RendererOptions {
  snapToGrid?: boolean;
  /** Whether a person may edit the study through this view (the default); one that is not only selects, pans and zooms. */
  editable?: boolean;
  /**
   * How far the host's own UI (a palette, a panel) reaches into the view from each edge, asked at each fit and
   * reveal: those keep the diagram inside the rest.
   */
  insets?: () => Insets;
}

export type { Insets };

export interface CanvasViewbox extends Viewbox {
  /** The bounds of the drawn diagram. */
  inner: Bounds;
  /** The container, in screen pixels. */
  outer: { width: number; height: number };
  /** The region of the diagram the view shows: the viewBox, widened to the view's own shape. */
  shown: Bounds;
}

/** How far an anchored host element sits right of the outline it follows, in screen pixels; and from the view's edge. */
const ANCHOR_GAP = 8;
const ANCHOR_MARGIN = 4;

/** How far, in diagram units, an edit must carry a shape before the view shows it travelling: a nudge just lands. */
const MOVE_TO_SHOW = 16;

/** Shapes created unnamed and useless: their label editor opens on drop. */
const EDIT_ON_CREATE_TYPES = new Set<string>([
  BPMN.Task, BPMN.UserTask, BPMN.ServiceTask, BPMN.ScriptTask, BPMN.ManualTask, BPMN.SendTask,
  BPMN.ReceiveTask, BPMN.BusinessRuleTask, BPMN.TextAnnotation, BPMN.Group,
]);

/** The events a view announces, each by id; a host listens with `canvas.on(event, listener)`. */
export interface CanvasEvents {
  /** The selection changed: the ids now selected. */
  select: readonly string[];
  /**
   * The scope the view shows: the id of the container it is drilled into, `undefined` for the whole diagram.
   * Announced on a drill-down, and whenever the view draws its study afresh after a load, an undo or a redo, before
   * it reselects.
   */
  scope: string | undefined;
  /** The `a` key asked for the append menu, on the selection by id. */
  appendMenu: readonly string[];
  /** A double click on the view's background asked for the add menu, at this point on screen (client coordinates). */
  addMenu: Point;
  /** A press on a flow's + asked for the menu of steps to insert on it: the flow's id, and the point on screen. */
  insertMenu: { edge: string; at: Point };
  /** The camera moved, or the view changed its size: what the view shows now. */
  camera: CanvasViewbox;
}

/** Let go of an erased element's group: no longer the element's, it fades where it was. */
function fadeOut(g: SVGGElement): void {
  g.removeAttribute('data-element-id');
  leave(g);
}

/** The internals the canvas's own specs read behind a view's public API. The package index does not export it. */
export interface CanvasInternals {
  readonly svg: SVGSVGElement;
  readonly labelEditing: LabelEditing;
  /** An element's `<g>`, as the view draws it. */
  graphics(id: string): SVGGElement | undefined;
  /** The element the view shows at `point`, in diagram coordinates. */
  hitTest(point: Point, options?: HitOptions): SceneElement | undefined;
}

const internals = new WeakMap<Canvas, CanvasInternals>();

/** The SVG, the label editor, an element's group and the hit test behind `canvas`. */
export function canvasInternals(canvas: Canvas): CanvasInternals {
  return internals.get(canvas)!;
}

export class Canvas {
  /** The study the canvas shows and edits. */
  readonly study: Study;
  private readonly create: Create;
  private readonly connect: Connect;
  private readonly container: HTMLElement;
  private readonly root: SVGSVGElement;
  private readonly layers: Layers;
  private readonly viewport: Viewport;
  private readonly renderer: Renderer;
  private readonly listeners = new Map<keyof CanvasEvents, Set<(value: never) => void>>();
  /** The selected elements and their chrome: outlines, handles, bendpoints, markers. */
  private readonly selectionSet: Selection;
  private readonly labelEditing: LabelEditing;
  private readonly rules: Rules;
  private readonly gestures: Gestures;
  private readonly customLayers = new Map<string, SVGGElement>();
  /** Stops hearing the study's changes. */
  private readonly stopListening: () => void;
  private snapToGrid: boolean;
  private isEditable: boolean;
  /** The container the view is drilled into; `undefined` shows the whole diagram. */
  private scopeNode?: SceneNode;
  private drag?: Drag;
  private appendPreview?: SVGGElement;
  private resizeObserver?: ResizeObserver;
  /** A host element kept beside the outline of the elements it follows (`anchor`). */
  private anchored?: { el: HTMLElement; ids: readonly string[]; side: 'right' | 'below' };
  /** What the host's own UI covers of the view: an anchored element stays clear of it. */
  private readonly insets?: () => Insets;
  /** Whether a gesture is under way: an anchored element steps aside for it. */
  private gesturing = false;
  private destroyed = false;

  /** Draw `study` into `container`, in the container's document, fitted, and follow its changes. */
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
    this.insets = options.insets;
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
    this.labelEditing = new LabelEditing({
      container: this.container,
      viewport: this.viewport,
      rename: (element, band, text) => this.study.rename({ id: element.id, name: text, ...(band === 'name' ? {} : { band }) }).ok,
      model: () => this.study.model,
      glyphReach: (node) => this.renderer.glyphReach(node),
      restoreFocus: () => this.focus(),
      // While its text is edited in place, an element drops its outline and its drawn text: the caption, else its own.
      onEditing: (element, editing) => {
        const mark = editing ? this.selectionSet.addMarker.bind(this.selectionSet) : this.selectionSet.removeMarker.bind(this.selectionSet);
        mark(element.id, EDITING_MARKER);
        mark((element.label ?? element).id, 'sf-label-hidden');
      },
    });

    this.create = new Create({
      getScene: () => this.scene,
      rules: this.rules,
      hitTest: (point) => this.hitTest(point),
      layer: this.layers.getLayer('overlays'),
      snap: (point) => this.snapPoint(point),
      getContainer: () => this.scopeNode,
      drop: (what, center, into) => {
        const made = this.made(this.study.add({ ...what, at: center, into: into?.id ?? this.scene.rootElement.id }));
        return made?.kind === 'node' ? made : undefined;
      },
      drawGhost: (prototype, bounds) => this.drawCreateGhost(prototype, bounds),
      markTarget: (target, allowed) => this.gestures.markDropTarget(target, allowed),
    });
    this.connect = new Connect({
      reconnect: (edge, end, node, waypoints) => this.study.reconnect({
        id: edge.id, ...(end === 'source' ? { from: node.id } : { to: node.id }), ...(waypoints ? { waypoints } : {}),
      }).ok,
      rules: this.rules,
      hitTest: (point) => this.hitTest(point),
      layer: this.layers.getLayer('overlays'),
      markTarget: (target, allowed) => this.gestures.markDropTarget(target, allowed),
      snap: (point) => this.snapPoint(point),
      link: (source, target) => {
        const made = this.made(this.study.connect({ from: source.id, to: target.id }));
        return made?.kind === 'edge' ? made : undefined;
      },
    });
    // The drawing takes the focus, and its keys reach the container's listeners from there: the host is no stop of its own.
    if (!this.root.hasAttribute('tabindex')) this.root.setAttribute('tabindex', '0');
    this.gestures = new Gestures(this, {
      create: this.create,
      connect: this.connect,
      drag: () => this.drag,
      overlays: this.layers.getLayer('overlays'),
      movableSelection: () => this.movableSelection(),
      viewportCentre: () => this.viewportCentre(),
      placed: (node) => this.placed(node),
      moveEnd: (edge, end, point) => this.moveEnd(edge, end, point),
      nudgeSelection: (dx, dy) => this.nudgeSelection(dx, dy),
      scope: () => this.scopeNode,
      appendMenu: (ids) => this.emit('appendMenu', ids),
      addMenu: (at) => this.emit('addMenu', at),
      insertMenu: (edge, at) => this.emit('insertMenu', { edge, at }),
      selection: this.selectionSet,
      scene: () => this.scene,
      rules: this.rules,
      viewport: this.viewport,
      gesture: (active) => {
        this.gesturing = active;
        this.placeAnchor();
      },
      editable: () => this.isEditable,
      svg: this.root,
      labelEditing: this.labelEditing,
      hitTest: (point, options) => this.hitTest(point, options),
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
    this.labelEditing.reset();
    this.clearAppendPreview();
    this.listeners.clear();
    this.layers.clear();
    this.customLayers.clear();
    this.renderer.graphicsById.clear();
    remove(this.root);
    this.drag = undefined;
  }

  // --- the document ---------------------------------------------------------------

  private get scene(): Scene {
    return studyInternals(this.study).scene;
  }

  /** Draw the study afresh, as a view that has just opened it: nothing selected, drilled into `scope` or nothing, fitted; the `scope` event says what it shows. */
  private drawStudy(scope?: SceneNode): void {
    this.resetInteraction();
    this.selectionSet.forget();
    this.scopeNode = scope;
    this.renderer.scope = scope;
    this.drag = new Drag({
      settle: (changed, rehome) => studyInternals(this.study).settle(changed, rehome),
      redraw: (elements) => this.redrawElements(elements),
      snapToGrid: this.snapToGrid,
      rules: this.rules,
      getScene: () => this.scene,
      getScope: () => this.scopeNode,
      hitTest: (point, options) => this.hitTest(point, options),
      obstacles: (moving) => obstaclesIn(this.scene, this.scopeNode, moving),
    });
    this.appendPreview = undefined;
    this.layers.clear();
    this.renderer.renderScene(this.scene, this.layers.getLayer('elements'));
    this.fit();
    this.emit('scope', this.scope);
  }


  getContainer(): HTMLElement {
    return this.container;
  }

  /** Hear `event`, as this view announces it by id; the returned function stops hearing it. */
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

  /** Select the elements `ids` names: one, several, or none with `null`; an id the view holds nothing for is skipped. */
  select(ids: string | readonly string[] | null): void {
    this.selectionSet.select(ids);
  }

  // --- elements -------------------------------------------------------------------

  /** Every node, edge and label, in scene order. */
  private all(): SceneElement[] {
    return [...this.scene.elementsById.values()];
  }

  /** The element the scene holds under `value`'s id, whether `value` is an id, an element or a stale copy; `undefined` when it holds none (the root included). A selection is always read from the scene as it stands. */
  private resolveElement(value: SceneElement | string): SceneElement | undefined {
    return this.scene.elementsById.get(typeof value === 'string' ? value : value.id);
  }

  // --- drill-down scope -------------------------------------------------------------

  /** The id of the container the view is drilled into; `undefined` while it shows the whole diagram. */
  get scope(): string | undefined {
    return this.scopeNode?.id;
  }

  /**
   * Drill into the container `id` names, drawn open or closed, to show only its contents; `undefined` shows the whole
   * diagram. False when that is what the view shows already, or `id` names nothing that holds contents.
   */
  setScope(id: string | undefined): boolean {
    const node = id === undefined ? undefined : this.scene.elementsById.get(id);
    if (id !== undefined && (node?.kind !== 'node' || !isExpandable(node.type))) return false;
    return this.showScope(node as SceneNode | undefined);
  }

  /** The ids of the document root and of every container on the way into the scope, the root's first. */
  get scopePath(): string[] {
    const path: string[] = [];
    for (let p = this.scopeNode; p; p = p.parent) if (isExpandable(p.type)) path.unshift(p.id);
    return [this.scene.rootElement.id, ...path];
  }

  /** Whether this view draws the element `id`: on the plane it shows, not folded inside a collapsed container. */
  draws(id: string): boolean {
    const element = this.scene.elementsById.get(id);
    return element !== undefined && !isHidden(element, this.scopeNode);
  }

  private showScope(node: SceneNode | undefined): boolean {
    if (this.scopeNode === node) return false;
    this.resetInteraction();
    this.scopeNode = node;
    this.renderer.scope = node;
    this.redrawElements(this.all());
    this.fit();
    this.emit('scope', this.scope);
    return true;
  }

  /** Drop what the user was in the middle of: a gesture, the label editor, the selection and the hover. */
  private resetInteraction(): void {
    this.gestures.cancel();
    this.labelEditing.reset();
    this.selectionSet.clear();
    this.selectionSet.setHovered(undefined);
  }

  // --- view -------------------------------------------------------------------------

  /**
   * The view's camera: the region of the diagram it shows and the scale it is drawn at (screen pixels per unit), with the
   * diagram's own extent (`inner`) and the view's size on screen (`outer`).
   */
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

  /** Updates what follows the camera: the anchored host element, and the listeners of `camera`. */
  private cameraMoved(): void {
    this.placeAnchor();
    if (this.listeners.get('camera')?.size) this.emit('camera', this.viewbox);
  }

  /** Show `box`, a region of the diagram. */
  setViewbox(box: Bounds): void {
    this.viewport.setViewbox(box);
  }

  /** Glide to `box`, a region of the diagram, over `ms` (the camera's own pace without it): whether it landed there,
   * once it does, or false once another move of the camera stopped it. At once where motion is reduced. */
  glideTo(box: Bounds, ms?: number): Promise<boolean> {
    return this.viewport.glideTo(box, ms);
  }

  /**
   * Zoom to a scale, a step in or out about the view's centre, or to fit what the view draws, gliding there; the scale
   * it lands on.
   */
  zoom(to: number | 'in' | 'out' | 'fit'): number {
    if (to === 'fit') return this.fit(true);
    const scale = this.viewport.destinedZoom();
    return this.viewport.zoom(to === 'in' ? scale * ZOOM_STEP : to === 'out' ? scale / ZOOM_STEP : to, undefined, true);
  }

  /** Fit what the view draws: at once, as a view that has just drawn its study does, or gliding there. */
  private fit(glide = false): number {
    const drawn = this.all().filter((element) => !isHidden(element, this.scopeNode));
    return this.viewport.fitBounds(boundsOf(drawn) ?? { x: 0, y: 0, width: 1000, height: 1000 }, 40, glide);
  }

  /** Centre the view on the element `id`, gliding there; false when the view draws nothing for it. */
  reveal(id: string): boolean {
    const element = this.scene.elementsById.get(id);
    if (!element || !this.draws(id)) return false;
    this.viewport.scrollToElement(element, true);
    return true;
  }

  /** The element's box on screen, in the page's pixels; nothing for what the view does not draw. */
  screenBox(id: string): Bounds | undefined {
    const element = this.scene.elementsById.get(id);
    const box = element && this.draws(id) ? boundsOf([element]) : undefined;
    return box && this.viewport.getAbsoluteBBox(box);
  }

  /**
   * Keep `el`, a host element fixed to the page, beside the outline of the elements `ids` names: right of it, level
   * with its top, or with `side` 'below' under it, level with its left (over it where the view has no room below,
   * and beside it where it has room for neither);
   * inside the view and clear of what the host's `insets` cover, as the camera and the edits move them; hidden during a gesture and while the view draws none of
   * them. `null` lets it go. The context pad floats on this, and the modeler's inline inspector under its step.
   */
  anchor(el: HTMLElement, ids: readonly string[] | null, side: 'right' | 'below' = 'right'): void {
    this.anchored = ids ? { el, ids, side } : undefined;
    this.placeAnchor();
  }

  private placeAnchor(): void {
    if (!this.anchored) return;
    const { el, ids, side } = this.anchored;
    const boxes = this.gesturing ? [] : ids.flatMap((id) => this.screenBox(id) ?? []);
    if (boxes.length === 0) {
      el.style.visibility = 'hidden';
      return;
    }
    const outline = OUTLINE_OFFSET * this.viewport.zoom();
    const left = Math.min(...boxes.map((box) => box.x)) - outline;
    const right = Math.max(...boxes.map((box) => box.x + box.width)) + outline;
    const top = Math.min(...boxes.map((box) => box.y)) - outline;
    const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + outline;
    // The view, less what the host's own panels cover of it.
    const view = this.container.getBoundingClientRect();
    const covered = { top: 0, right: 0, bottom: 0, left: 0, ...this.insets?.() };
    const frame = { left: view.left + covered.left, top: view.top + covered.top, right: view.right - covered.right, bottom: view.bottom - covered.bottom };
    const clamp = (value: number, low: number, high: number): number => Math.round(Math.max(low, Math.min(value, high)));
    const below = bottom + ANCHOR_GAP;
    const above = top - ANCHOR_GAP - el.offsetHeight;
    const fitsBelow = below + el.offsetHeight <= frame.bottom - ANCHOR_MARGIN;
    const fitsAbove = above >= frame.top + ANCHOR_MARGIN;
    // Under it, else over it; with room for neither, beside it, as on the right.
    const [atX, atY] = side === 'right' || (!fitsBelow && !fitsAbove)
      ? [right + ANCHOR_GAP, top]
      : [left, fitsBelow ? below : above];
    const x = clamp(atX, frame.left + ANCHOR_MARGIN, frame.right - el.offsetWidth - ANCHOR_MARGIN);
    const y = clamp(atY, frame.top + ANCHOR_MARGIN, frame.bottom - el.offsetHeight - ANCHOR_MARGIN);
    el.style.transform = `translate(${x}px, ${y}px)`;
    el.style.visibility = 'visible';
  }

  /**
   * Mark the elements `ids` names, or clear the mark with `on` false: the view draws `dimmed` faded and `error`
   * glowing red; any other marker is a class, `sf-mark-<marker>`, on each element's group for the host's CSS. A mark
   * outlives the element's redraws; an id the view holds nothing for is skipped.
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
    this.drag?.setSnapToGrid(on);
  }

  /** Whether a person may edit the study through this view: move, resize, create, connect, rename, delete, undo. */
  get editable(): boolean {
    return this.isEditable;
  }

  /** Let a person edit through this view, or not; an edit under way is dropped. */
  setEditable(on: boolean): void {
    this.isEditable = on;
    if (on) return;
    this.gestures.cancel();
    this.labelEditing.reset();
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

  /**
   * Draw the scene as it now stands over what is drawn, keyed by id: the one path an edit, an undo and a redo take.
   * A group whose id the scene no longer holds goes, one for an element it newly holds comes, and those `changed`
   * names are drawn again: an edit's, or every one after an undo or a redo, whose scene is another. Where the page
   * animates, what went fades, what came settles in, and what moved far travels; the camera, the selection and the
   * container drilled into stay, by id.
   */
  private reconcile(changed: readonly string[] | 'all'): void {
    const scene = this.scene;
    // An edit the study made by reading its document back holds another scene too.
    const replaced = changed === 'all' || this.renderer.drawing !== scene;
    if (replaced) {
      // Another scene: anything that points into the old one is dropped and found again by id.
      this.gestures.cancel();
      this.labelEditing.reset();
      this.selectionSet.setHovered(undefined);
      this.renderer.adopt(scene);
      const scope = this.scopeNode && scene.elementsById.get(this.scopeNode.id);
      if (this.scopeNode && !(scope?.kind === 'node' && isExpandable(scope.type))) return this.drawStudy();
      this.scopeNode = scope?.kind === 'node' ? scope : undefined;
      this.renderer.scope = this.scopeNode;
    }
    const ids = replaced ? [...this.renderer.graphicsById.keys()] : changed;
    const before = moves(this.root) ? this.placesOf(ids) : undefined;
    const gone = [...this.renderer.graphicsById.keys()].filter((id) => !scene.elementsById.has(id));
    if (gone.length > 0) this.eraseRemoved(gone);
    const redrawn = ids.flatMap((id) => (this.renderer.graphicsById.has(id) ? scene.elementsById.get(id) ?? [] : []));
    const fresh = [...scene.elementsById.values()]
      .filter((element) => !this.renderer.graphicsById.has(element.id) && !(element.kind === 'label' && this.renderer.graphicsById.has(element.owner.id)))
      .sort((a, b) => zRankOf(a) - zRankOf(b));
    for (const element of fresh) if (!this.renderer.graphicsById.has(element.id)) enter(this.mount(element));
    this.redrawElements(redrawn);
    if (replaced) {
      this.renderer.refreshJumps();
      // The view now shows another object, so a host re-reads it: the scope first, then the selection, which
      // re-selecting by id announces.
      this.emit('scope', this.scope);
      const selected = this.selectionSet.get().map((element) => element.id);
      if (selected.length > 0) this.selectionSet.select(selected);
    }
    if (before) this.showMoves(before, redrawn);
    this.restack();
    this.placeAnchor();
  }

  /** Where the view draws the shapes and captions `ids` names now, by id. */
  private placesOf(ids: readonly string[]): Map<string, Point> {
    const places = new Map<string, Point>();
    for (const id of ids) {
      const g = this.renderer.graphicsById.get(id);
      if (g && !g.classList.contains('sf-connection')) places.set(id, translation(g));
    }
    return places;
  }

  /**
   * Show the shapes and captions an edit carried far (a layout, a spread) travelling from where they were drawn `before`,
   * and the connections they pull redrawn once they arrive.
   */
  private showMoves(before: ReadonlyMap<string, Point>, changed: readonly SceneElement[]): void {
    const travelled = new Set<string>();
    for (const [id, from] of before) {
      const g = this.renderer.graphicsById.get(id);
      if (!g) continue;
      const to = translation(g);
      if (Math.hypot(to.x - from.x, to.y - from.y) < MOVE_TO_SHOW) continue;
      slide(g, from, to);
      travelled.add(id);
    }
    if (travelled.size === 0) return;
    for (const element of changed) {
      if (element.kind !== 'edge' || !(travelled.has(element.source?.id ?? '') || travelled.has(element.target?.id ?? ''))) continue;
      const g = this.renderer.graphicsById.get(element.id);
      if (g) follow(g);
    }
    for (const g of this.layers.getLayer('elements').querySelectorAll('.sf-implied')) {
      if (travelled.has(g.getAttribute('data-source') ?? '') || travelled.has(g.getAttribute('data-target') ?? '')) follow(g);
    }
  }

  /** Erase what a commit removed, and let go of it: the label editor, the hover, the markers, the selection. */
  private eraseRemoved(removed: readonly string[]): void {
    const gone = new Set(removed);
    const session = this.labelEditing.getSession();
    if (session && gone.has(session.element.id)) this.labelEditing.cancel();
    const hovered = this.selectionSet.getHovered();
    if (hovered && gone.has(hovered.id)) this.selectionSet.setHovered(undefined);
    for (const id of removed) {
      this.renderer.erase(id, fadeOut);
      this.renderer.erase(labelIdOf({ id }), fadeOut);
      this.selectionSet.forget(id);
    }
    const selected = this.selectionSet.get();
    const keep = selected.filter((element) => !gone.has(element.kind === 'label' ? element.owner.id : element.id));
    if (keep.length < selected.length) this.selectionSet.select(keep.length > 0 ? keep : null);
  }

  /**
   * Keep the elements layer in paint order (`zRankOf`): a commit that moves shapes into or out of a container re-sorts
   * it, and the links the file does not hold go back in among them.
   */
  private restack(): void {
    const scene = this.scene;
    const layer = this.layers.getLayer('elements');
    const entries = Array.from(layer.children).flatMap((g, index) => {
      const element = scene.elementsById.get(g.getAttribute('data-element-id') ?? '');
      return g.classList.contains('sf-implied') ? [] : [{ g, index, rank: element ? zRankOf(element) : 0 }];
    });
    if (entries.every((entry, i) => i === 0 || entries[i - 1].rank <= entry.rank)) return;
    entries.sort((a, b) => a.rank - b.rank || a.index - b.index);
    for (const { g } of entries) layer.appendChild(g);
    this.renderer.drawImplied(layer);
  }

  /**
   * Re-draw `elements` (and their captions) from the scene, and the links the file does not hold, which may run to any
   * of them; then refresh the selection chrome.
   */
  private redrawElements(elements: readonly SceneElement[]): void {
    const seen = new Set<string>();
    for (const element of elements) {
      if (seen.has(element.id)) continue;
      seen.add(element.id);
      if (element.kind === 'label') {
        if (!element.owner.label) continue;
        this.renderer.redraw(element);
        this.selectionSet.restoreMarkers(element.id);
        continue;
      }
      const label = element.label;
      if (!this.renderer.redraw(element)) continue;
      this.selectionSet.restoreMarkers(element.id);
      if (!label) {
        const labelId = labelIdOf(element);
        if (this.renderer.erase(labelId)) {
          this.selectionSet.forget(labelId);
          if (this.selectionSet.isSelected(labelId)) this.selectionSet.select(this.selectionSet.get().filter((e) => e.id !== labelId));
        }
      } else {
        if (this.renderer.graphicsById.has(label.id)) this.renderer.redraw(label);
        else this.mount(label);
        this.selectionSet.restoreMarkers(label.id);
      }
    }
    this.renderer.refreshJumps(elements);
    this.renderer.drawImplied(this.layers.getLayer('elements'));
    this.selectionSet.refresh();
  }

  /** Draw a new element into the elements layer at its z-rank, with what the selection already marks on it. */
  private mount(element: SceneElement): SVGGElement {
    const g = this.renderer.draw(element);
    const layer = this.layers.getLayer('elements');
    const owner = element.kind === 'label' ? this.renderer.graphicsById.get(element.owner.id) : undefined;
    if (owner?.parentNode === layer) layer.insertBefore(g, owner.nextSibling);
    else layer.insertBefore(g, this.firstAbove(layer, element));
    this.renderer.graphicsById.set(element.id, g);
    this.selectionSet.restoreMarkers(element.id);
    if (element.kind === 'edge') this.renderer.refreshJumps([element]);
    if (element.kind !== 'label' && element.label) this.mount(element.label);
    return g;
  }

  private firstAbove(layer: SVGGElement, element: SceneElement): ChildNode | null {
    const scene = this.scene;
    const rank = zRankOf(element);
    for (const child of Array.from(layer.childNodes)) {
      const id = (child as Element).getAttribute?.('data-element-id');
      const other = id ? scene.elementsById.get(id) : undefined;
      if (other && zRankOf(other) > rank) return child;
    }
    return null;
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

  /** The selected shapes and captions a move carries. */
  private movableSelection(): Movable[] {
    return this.selectionSet.get().filter((e): e is Movable => e.kind !== 'edge');
  }

  // --- create / connect ----------------------------------------------------------------

  /** Begin a create drag from the palette; `event` may originate outside the canvas. False for a template the catalog lacks. */
  startCreate(event: MouseEvent | undefined, what: NewElement): boolean {
    const shape = shapeOf(this.scene.model.metamodel.catalog, what);
    return this.isEditable && !!shape && this.gestures.startCreate(event, what, prototypeOf(shape, draftOf(this.scene.model, shape)));
  }

  /**
   * Add `what` where the screen point `at` (client coordinates) falls, as a create drag let go there would: into the
   * container under it, the drill-down scope on bare background; then select it, and name it when task-like. False
   * where it may not go.
   */
  addAt(what: NewElement, at: Point): boolean {
    const shape = shapeOf(this.scene.model.metamodel.catalog, what);
    if (!this.isEditable || !shape) return false;
    const node = this.create.place(what, prototypeOf(shape, draftOf(this.scene.model, shape)), this.viewport.toDiagram(at));
    if (node) this.placed(node);
    return !!node;
  }

  /** A freshly created shape: selected, and (for a task-like shape) named, where the view shows. */
  private placed(node: SceneNode): void {
    this.selectionSet.select(node);
    const shown = this.container.checkVisibility?.({ visibilityProperty: true }) ?? true;
    if (shown && (EDIT_ON_CREATE_TYPES.has(node.type) || isCollapsed(node))) this.labelEditing.activate(node);
  }

  /** The element a study verb made, as the scene holds it. */
  private made(result: StudyResult): SceneElement | undefined {
    return result.id === undefined ? undefined : this.scene.elementsById.get(result.id);
  }

  /**
   * Click-append: the study adds `what` beside `from` and connects the two; then the view pans to show it, and it is
   * selected, and named when task-like.
   */
  append(from: string, what: NewElement): StudyResult {
    if (!this.isEditable) return { ok: false, reason: 'this view is not editable', added: [], changed: [], removed: [] };
    const result = this.study.append({ ...what, from });
    const made = this.made(result);
    if (made?.kind === 'node') {
      this.viewport.bringIntoView(made, undefined, true);
      this.placed(made);
    }
    return result;
  }

  /**
   * Click-insert: the study puts `what` on the sequence flow `edge`, between its ends; then the view shows it, selects
   * it, and names it when task-like.
   */
  insert(edge: string, what: NewElement): StudyResult {
    if (!this.isEditable) return { ok: false, reason: 'this view is not editable', added: [], changed: [], removed: [] };
    const result = this.study.insert({ ...what, into: edge });
    const made = this.made(result);
    if (made?.kind === 'node') {
      this.viewport.bringIntoView(made, undefined, true);
      this.placed(made);
    }
    return result;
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
    const drag = this.drag;
    if (!drag || drag.isActive()) return false;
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
    if (!this.isEditable) return { ok: false, reason: 'this view is not editable', added: [], changed: [], removed: [] };
    return this.study.remove({ ids: this.selectionSet.get().map((element) => element.id) });
  }
}
