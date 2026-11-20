/**
 * Draws the scene: one `<g>` per node, edge and label in the elements layer, in
 * z-rank order, and among them the links the file does not hold (`study/implied.ts`).
 * Icons come from the host's resolver.
 */

import { BPMN } from '@core/constants.ts';
import { categoryOf, choreographyBandHeight, dataStoreRim, isDataStore, PARTICIPANT_BAND } from '@core/document/outline.ts';
import { isPastedImage } from '@core/model/pastedImages.ts';
import { DATA_INPUT_ASSOCIATION, DATA_OUTPUT_ASSOCIATION, isDataAssociationType } from '@core/element/index.ts';
import { readAttribute, type Element, type StudyModel } from '@core/model/index.ts';
import { attributeOverridesIn } from '@core/model/parameters.ts';
import { toLocalName } from '@core/naming.ts';
import { getCatalog, hasCatalog, type TypeCatalog } from '@core/notation/index.ts';

import { bandsOf, isTypedChoreography } from '@canvas/study/choreography.ts';
import { normalizeColor } from '@canvas/study/color.ts';

import { drawnNameOf, idsIn, listOf, nameOf } from '@canvas/study/elements.ts';
import { impliedLinks, type ImpliedLink } from '@canvas/study/implied.ts';
import type { Point, Scene, SceneEdge, SceneElement, SceneLabel, SceneNode } from '@canvas/study/scene.ts';
import { depthOf, isHidden, zRankOf } from '@canvas/study/tree.ts';
import { drawIcon, drawIconText, drawImageIcon, type IconResolver } from '@canvas/render/icons.ts';
import { boxesMeet, boxOf, EDGE_CORNER_RADIUS, lineJumps, type Box, type Span } from '@canvas/render/jumps.ts';
import {
  alignedX,
  CHROME,
  drawBandText,
  drawInternalLabel,
  drawLabel,
  isOneRow,
  type GlyphReach,
  NOTE_FONT,
  styled,
  textLine,
  WEIGHT,
} from '@canvas/render/labels.ts';
import { fit, FONT, LINE_HEIGHT, textWidth, wrap } from '@canvas/study/text.ts';
import {
  activityMarkers,
  bandPath,
  CORNER_RADIUS,
  drawDataObject,
  drawDataStore,
  drawDiamond,
  drawEvent,
  drawGroup,
  drawParticipant,
  drawTask,
  drawPastedImage,
  drawTextAnnotation,
  participantInstances,
  STROKE_WIDTH,
  type EventKind,
  type ShapeStyle,
} from '@canvas/render/shapes.ts';
import { append, appendNew, attr, create, group, remove } from '@canvas/render/svg.ts';
import { INK } from '@canvas/view/theme.ts';

const THICK_ACTIVITY = new Set<string>([BPMN.CallActivity, 'bpmn:Transaction']);
const EDGE_TYPES = new Set<string>([
  BPMN.SequenceFlow, BPMN.MessageFlow, BPMN.Association, DATA_INPUT_ASSOCIATION, DATA_OUTPUT_ASSOCIATION,
]);

/**
 * The marker row a lane leaves to the container it divides: `CHROME.foot` when that container draws
 * bottom-centre markers and the lane reaches its bottom edge, else nothing. Only a sub-process asks
 * for it; a pool marks its multiplicity in its title band, which no lane covers.
 */
function footRoom(catalog: TypeCatalog, node: SceneNode): number {
  const owner = node.parent;
  if (node.type !== BPMN.Lane || !owner || activityMarkers(catalog, owner).length === 0) return 0;
  return node.y + node.height >= owner.y + owner.height - 1 ? CHROME.foot : 0;
}

/** The type glyph, tucked into the top-left corner; its row is what `CHROME.head` keeps clear. */
const TYPE_ICON = { x: 3, y: 3, size: 24 };
/** How far in the type glyph's ink reaches: a glyph stops short of its box. */
const TYPE_ICON_REACH = 24;
const MARKER_SIZE = 16;
/** The gap the pool's title-band marker keeps from the band's foot, and from the name above it. */
const BAND_MARKER_GAP = 6;
const OVERLAY_ICON_SIZE = 16;
const OVERLAY_ICON_INSET = 6;
const OVERLAY_ICON_GAP = 4;
/** Badges share the glyph row's centre line. */
const OVERLAY_ICON_Y = TYPE_ICON.y + (TYPE_ICON.size - OVERLAY_ICON_SIZE) / 2;
const EVENT_ICON_SIZE = 20;
const DATA_ICON_SIZE = 20;
const ANNOTATION_PADDING = 7;

/** The ink of the text a shape draws: its stroke when it is coloured, as a caption beside it takes; its `font` may say otherwise. */
function inkOf(node: SceneNode): string {
  return node.stroke ?? INK.text;
}

/** The schema type `element` is an instance of: its extension type, else its BPMN type. */
function schemaTypeOf(model: StudyModel, element: Element): string {
  return model.extensionType(element) ?? model.host(element);
}

/**
 * The value of the attribute a type's `meta.glyph` names, drawn as text over the type icon; a custom icon
 * replaces it. Like the other schema decorations below, nothing is drawn before a catalog is installed.
 */
function iconGlyph(model: StudyModel, element: Element): string | undefined {
  if (!hasCatalog()) return undefined;
  const name = getCatalog().getType(model.extensionType(element))?.meta?.glyph;
  if (typeof name !== 'string') return undefined;
  if (model.attribute(element, 'icon')) return undefined;
  // The value a run reads: the one the Parameters wired into the task set, else its own.
  const override = attributeOverridesIn(model, element).get(name);
  const value = override ? override.value : model.attributeOrDefault(element, name);
  if (typeof value !== 'string' || !value) return undefined;
  return value.toUpperCase();
}

/** Icon keys of schema attributes declaring `meta.icon` that hold a value on `element`. */
function overlayIconsOf(model: StudyModel, element: Element): string[] {
  if (!hasCatalog()) return [];
  const keys: string[] = [];
  for (const attr of getCatalog().instanceAttributesOf(schemaTypeOf(model, element))) {
    const icon = attr.meta?.icon;
    if (typeof icon === 'string' && icon && readAttribute(model, element, attr.name)) keys.push(icon);
  }
  return keys;
}

/** The icon the schema gives the literal a data store's `format` holds, looked up in the enumeration that attribute declares. */
function formatIconOf(model: StudyModel, element: Element): string | undefined {
  if (!hasCatalog()) return undefined;
  const format = model.attributeOrDefault(element, 'format');
  if (typeof format !== 'string' || !format) return undefined;
  const catalog = getCatalog();
  const enumeration = catalog.enumOf(catalog.attributeOf(schemaTypeOf(model, element), 'format')?.type);
  const icon = enumeration?.literals.find((literal) => literal.value === format)?.icon;
  return typeof icon === 'string' && icon ? icon : undefined;
}

function eventKind(node: SceneNode): EventKind {
  switch (node.type) {
    case BPMN.EndEvent: return 'end';
    case BPMN.IntermediateThrowEvent: return 'intermediateThrow';
    case BPMN.IntermediateCatchEvent: return 'intermediateCatch';
    case BPMN.BoundaryEvent: return 'boundary';
    default: return 'start';
  }
}

/**
 * A deeper shade of `color` in its own hue: lightness down by `amount` at the same HSL saturation, so a pale red
 * deepens to a red rather than greying.
 */
function shade(color: string, amount = 0.08): string {
  let hex: string | undefined;
  try {
    hex = normalizeColor(color);
  } catch {
    return color;
  }
  if (!hex) return color;
  const value = Number.parseInt(hex.slice(1), 16);
  const channels = [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff].map((c) => c / 255);
  const lightness = (Math.max(...channels) + Math.min(...channels)) / 2;
  const deeper = Math.max(0, lightness - amount);
  // The spread between channels that full saturation allows at a lightness; scaling by it holds the saturation.
  const spread = (l: number): number => 1 - Math.abs(2 * l - 1);
  const scale = spread(lightness) > 0 ? spread(deeper) / spread(lightness) : 0;
  const shaded = channels.map((c) => Math.round(Math.max(0, Math.min(1, deeper + (c - lightness) * scale)) * 255));
  return `#${shaded.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

export interface RendererOptions {
  iconResolver?: IconResolver;
}

export class Renderer {
  readonly graphicsById = new Map<string, SVGGElement>();
  /** The drill-down scope, which decides what is drawn hidden. */
  scope?: SceneNode;
  private scene?: Scene;
  private readonly iconResolver?: IconResolver;
  /** Each drawn edge's box when its jumps were last cut, by id; and the boxes of erased edges, whose crossings go. */
  private readonly jumpBoxes = new Map<string, Box>();
  private readonly vacated: Box[] = [];
  /** While a whole scene is drawn, the jumps wait for one pass at the end. */
  private drawingScene = false;
  /** The groups of the links drawn last that the file does not hold. */
  private implied: SVGGElement[] = [];
  /** The document it draws in: what it mints before it has a parent to draw it into. */
  private readonly doc: Document;

  constructor(doc: Document, options: RendererOptions = {}) {
    this.doc = doc;
    this.iconResolver = options.iconResolver;
  }

  /** The name drawn for `element` ({@link drawnNameOf}); the model keeps the raw name. */
  private nameOf(element: Element): string {
    return this.scene ? drawnNameOf(this.scene.model, element) : nameOf(element);
  }

  /** The study model drawn from. */
  private get model(): StudyModel {
    return this.scene!.model;
  }

  /** The scene drawn from. */
  get drawing(): Scene | undefined {
    return this.scene;
  }

  /** Draw `scene` into `layer` in paint order: every element, or those `shows` keeps, and the links the file does not hold. */
  renderScene(scene: Scene, layer: SVGElement, shows: (element: SceneElement) => boolean = () => true): void {
    this.graphicsById.clear();
    this.jumpBoxes.clear();
    this.vacated.length = 0;
    this.implied = [];
    this.scene = scene;
    const elements = [...scene.elementsById.values()].filter(shows).sort((a, b) => zRankOf(a) - zRankOf(b));
    // The jumps are cut once, over the whole scene, when everything is drawn.
    this.drawingScene = true;
    try {
      for (const element of elements) {
        const g = this.draw(element);
        append(layer, g);
        if (element.id) this.graphicsById.set(element.id, g);
      }
    } finally {
      this.drawingScene = false;
    }
    this.refreshJumps();
    this.drawImplied(layer);
  }

  /**
   * Draw afresh the links the view draws that the file does not hold (`study/implied.ts`), into `layer` where a flow
   * between the same ends would paint (`zRankOf`): over the lanes they cross, under the shapes they join.
   */
  drawImplied(layer: SVGElement): void {
    for (const g of this.implied) remove(g);
    const ranked = (this.scene ? impliedLinks(this.scene, this.scope) : [])
      .map((link) => ({ g: drawImpliedLink(this.doc, link), rank: 2 * Math.max(depthOf(link.source), depthOf(link.target)) }))
      .sort((a, b) => a.rank - b.rank);
    // The layer is in paint order, so one pass puts each link before the first group that paints above it.
    let next = 0;
    for (const child of Array.from(layer.children)) {
      if (next === ranked.length) break;
      const element = this.scene?.elementsById.get(child.getAttribute('data-element-id') ?? '');
      if (!element) continue;
      const rank = zRankOf(element);
      for (; next < ranked.length && ranked[next].rank < rank; next += 1) layer.insertBefore(ranked[next].g, child);
    }
    for (; next < ranked.length; next += 1) append(layer, ranked[next].g);
    this.implied = ranked.map(({ g }) => g);
  }

  /** Draw from `scene` from now on, the groups already drawn kept by id: another scene after an undo or a redo. */
  adopt(scene: Scene): void {
    this.scene = scene;
    this.jumpBoxes.clear();
    this.vacated.length = 0;
  }

  draw(element: SceneElement): SVGGElement {
    if (element.kind === 'node') return this.drawShape(element);
    if (element.kind === 'edge') return this.drawEdge(element);
    return this.drawLabelElement(element);
  }

  /** Re-draw one element in place; `undefined` when it was never drawn. */
  redraw(element: SceneElement): SVGGElement | undefined {
    const old = this.graphicsById.get(element.id);
    const parent = old?.parentNode;
    if (!old || !parent) return undefined;
    const g = this.draw(element);
    parent.replaceChild(g, old);
    this.graphicsById.set(element.id, g);
    return g;
  }

  /** Stop drawing the element `id`: its group goes to `dispose`, which removes it unless told otherwise. */
  erase(id: string, dispose: (g: SVGGElement) => void = remove): boolean {
    const g = this.graphicsById.get(id);
    if (!g) return false;
    dispose(g);
    this.graphicsById.delete(id);
    // An edge that jumped over an erased edge no longer crosses anything there.
    const box = this.jumpBoxes.get(id);
    if (box) this.vacated.push(box);
    this.jumpBoxes.delete(id);
    return true;
  }

  drawShape(node: SceneNode): SVGGElement {
    const g = group(this.doc, node.x, node.y, {
      class: 'sf-shape',
      'data-element-id': node.id,
      'data-element-type': node.type,
      display: isHidden(node, this.scope) ? 'none' : null,
    });
    const style: ShapeStyle = { stroke: node.stroke ?? INK.stroke, fill: node.fill ?? INK.fill };
    const iconColor = node.stroke ?? INK.muted;
    const name = this.nameOf(node.element);

    switch (categoryOf(node.type)) {
      case 'event': {
        const kind = eventKind(node);
        drawEvent(g, node.width, node.height, style, kind, this.runsBeside(node));
        this.drawEventIcons(g, node, style.stroke, kind);
        break;
      }
      case 'task': {
        drawTask(g, node.width, node.height, style, THICK_ACTIVITY.has(node.type));
        this.drawGlyphsAndName(g, node, name, iconColor, style.stroke);
        break;
      }
      case 'gateway':
        drawDiamond(g, node.width, node.height, style);
        this.drawGatewayGlyph(g, node, style.stroke);
        this.drawOverlayIcons(g, node, iconColor);
        break;
      case 'data':
        if (isDataStore(node.type)) drawDataStore(g, node.width, node.height, style);
        else drawDataObject(g, node.width, node.height, style);
        this.drawDataIcons(g, node, iconColor);
        this.drawOverlayIcons(g, node, iconColor);
        break;
      case 'choreography': {
        if (this.drawsBands(node)) {
          // Bands name the parties; the type glyph sits in the middle band, where the task's own name is.
          this.drawChoreography(g, node, style, name);
          const band = choreographyBandHeight(node.height);
          const middle = { ...node, height: node.height - 2 * band } as SceneNode;
          const inner = append(g, group(this.doc, 0, band));
          this.drawTypeGlyph(inner, middle, iconColor, style.stroke, isOneRow(middle, name, this.glyphReach(node)));
          this.drawOverlayIcons(g, node, iconColor);
        } else {
          // A typed one (a cognitive task) naming no party: the study's own participant takes it, and it is drawn
          // as the plain task it reads as. A plain choreography task keeps its default bands, which are its point.
          drawTask(g, node.width, node.height, style, false);
          this.drawGlyphsAndName(g, node, name, iconColor, style.stroke);
        }
        break;
      }
      case 'group':
        drawGroup(g, node.width, node.height, style);
        this.drawGroupLabel(g, node, node.stroke ?? INK.muted);
        break;
      case 'annotation': {
        const pasted = isPastedImage(node.element);
        const href = pasted ? this.scene?.pastedImages?.get(String(node.element.text)) : undefined;
        if (href) {
          drawPastedImage(g, node.width, node.height, href);
          break;
        }
        drawTextAnnotation(g, node.width, node.height, style);
        const text = pasted ? 'an image this file does not hold' : node.element.text;
        this.drawAnnotationText(g, node, (typeof text === 'string' && text) || name, inkOf(node));
        break;
      }
      case 'participant': {
        if (node.type === BPMN.Participant && node.isExpanded === false) {
          // A pool drawn closed is BPMN's black box: a strip with the name across it, no band, nothing inside.
          drawParticipant(g, node.width, node.height, style, true);
          this.drawPoolMarker(g, node, iconColor);
          drawInternalLabel(g, node, name, inkOf(node));
          break;
        }
        // A lane is painted after the container it divides, so it stops above that container's marker row.
        drawParticipant(g, node.width, node.height - footRoom(this.model.metamodel.catalog, node), style);
        this.drawParticipantLabel(g, node, name, inkOf(node), this.drawBandMarker(g, node, iconColor));
        break;
      }
      default:
        drawTask(g, node.width, node.height, { ...style, fill: 'none' });
        drawInternalLabel(g, node, name, inkOf(node));
        break;
    }
    return g;
  }

  drawEdge(edge: SceneEdge): SVGGElement {
    const g = group(this.doc, 0, 0, {
      class: 'sf-connection',
      'data-element-id': edge.id,
      'data-element-type': edge.type,
      display: isHidden(edge, this.scope) ? 'none' : null,
    });
    append(g, linePath(this.doc, 'sf-connection-line', edge.type, edge.waypoints, edge.stroke, {
      jumps: this.drawingScene ? [] : this.jumpsOf(edge), element: edge.element, isDefault: isDefaultFlow(edge),
    }));
    return g;
  }

  /**
   * Re-cut line jumps where they may have changed: a crossing belongs to two edges, and only one of them was redrawn.
   * Given what changed, the edges re-cut are those whose boxes meet a changed edge's old or new box, or an erased
   * edge's; without, every edge is.
   */
  refreshJumps(changed?: Iterable<SceneElement>): void {
    const edges = this.edges();
    const boxes = new Map(edges.map((edge) => [edge, boxOf(edge.waypoints)] as const));
    let affected = edges;
    if (changed) {
      const regions = this.vacated.splice(0);
      const moved = new Set<SceneEdge>();
      for (const element of changed) {
        if (element.kind !== 'edge') continue;
        moved.add(element);
        const before = this.jumpBoxes.get(element.id);
        if (before) regions.push(before);
        const now = boxes.get(element);
        if (now) regions.push(now);
      }
      if (regions.length === 0) return;
      affected = edges.filter((edge) => moved.has(edge) || regions.some((region) => boxesMeet(region, boxes.get(edge)!)));
    }
    for (const edge of affected) {
      const line = this.graphicsById.get(edge.id)?.querySelector('.sf-connection-line');
      line?.setAttribute('d', roundedPathData(edge.waypoints, EDGE_CORNER_RADIUS, this.jumpsOf(edge, edges, boxes)));
      // Kept only here, once the box it replaces has been read: a redraw of the edge must not overwrite it first.
      this.jumpBoxes.set(edge.id, boxes.get(edge)!);
    }
  }

  private edges(): SceneEdge[] {
    return [...this.scene?.elementsById.values() ?? []].filter((element): element is SceneEdge => element.kind === 'edge');
  }

  /** Where `edge` hops the edges it crosses, in paint order; only the edges whose boxes meet its own are tried. */
  private jumpsOf(edge: SceneEdge, edges = this.edges(), boxes?: ReadonlyMap<SceneEdge, Box>): Span[][] {
    const box = boxes?.get(edge) ?? boxOf(edge.waypoints);
    const below: Point[][] = [];
    const above: Point[][] = [];
    let seen = false;
    for (const other of edges) {
      if (other === edge) seen = true;
      else if (boxesMeet(box, boxes?.get(other) ?? boxOf(other.waypoints)) && !isHidden(other, this.scope)) {
        (seen ? above : below).push(other.waypoints);
      }
    }
    return lineJumps(edge.waypoints, below, above);
  }

  drawLabelElement(label: SceneLabel): SVGGElement {
    const g = drawLabel(this.doc, label, this.nameOf(label.element), label.owner.stroke ?? INK.muted);
    if (isHidden(label, this.scope)) g.setAttribute('display', 'none');
    return g;
  }

  /** A task's glyphs and name: the glyphs in their corners and at its foot, or level with the name when it is too short for that. */
  private drawGlyphsAndName(g: SVGGElement, node: SceneNode, name: string, iconColor: string, stroke: string): void {
    const reach = this.glyphReach(node);
    const row = isOneRow(node, name, reach);
    this.drawTypeGlyph(g, node, iconColor, stroke, row);
    this.drawMarkers(g, node, iconColor, row);
    this.drawOverlayIcons(g, node, iconColor, OVERLAY_ICON_INSET, row ? (node.height - OVERLAY_ICON_SIZE) / 2 : OVERLAY_ICON_Y);
    drawInternalLabel(g, node, name, inkOf(node), reach);
  }

  /** The type glyph and the lettering over it, in the top-left corner or, on one `row` with the name, level with it. */
  private drawTypeGlyph(g: SVGGElement, node: SceneNode, color: string, stroke: string, row: boolean): void {
    const y = row ? (node.height - TYPE_ICON.size) / 2 : TYPE_ICON.y;
    const key = toLocalName(node.type);
    if (key) drawIcon(g, key, TYPE_ICON.x, y, TYPE_ICON.size, color, this.iconResolver, node.element);
    drawIconText(g, iconGlyph(this.model, node.element), TYPE_ICON.x, y, TYPE_ICON.size, stroke);
  }

  /** Whether a choreography task draws its participant bands: a typed one naming no party reads as a plain task. */
  private drawsBands(node: SceneNode): boolean {
    return !isTypedChoreography(this.model, node.element) || idsIn(node.element.participantRef).length > 0;
  }

  /**
   * How far the glyphs a task draws around its name reach in from the sides of its shape. A choreography task's badges
   * sit up in its top band, away from its name, and it draws no markers.
   */
  glyphReach(node: SceneNode): GlyphReach {
    const key = toLocalName(node.type);
    const typed = (key && this.iconResolver?.(key, node.element)) || iconGlyph(this.model, node.element);
    const resolver = this.iconResolver;
    const inBand = categoryOf(node.type) === 'choreography' && this.drawsBands(node);
    const badges = resolver && !inBand ? overlayIconsOf(this.model, node.element).filter((badge) => resolver(badge)).length : 0;
    const run = (count: number, size: number): number => count * size + (count - 1) * OVERLAY_ICON_GAP;
    const right = badges > 0 ? OVERLAY_ICON_INSET + run(badges, OVERLAY_ICON_SIZE) : 0;
    const markers = activityMarkers(this.model.metamodel.catalog, node).length;
    const row = markers > 0 ? (right > 0 ? right + OVERLAY_ICON_GAP : OVERLAY_ICON_INSET) + run(markers, MARKER_SIZE) : right;
    return { left: typed ? TYPE_ICON_REACH : 0, right, row, foot: markers > 0 ? CHROME.foot : 0 };
  }

  /** Whether a boundary event leaves its activity running when it happens (`cancelActivity: false`). An error
   * boundary event always ends its activity, whatever it says. */
  private runsBeside(node: SceneNode): boolean {
    const { cancelActivity } = node.element;
    if (node.type !== BPMN.BoundaryEvent || (cancelActivity !== false && cancelActivity !== 'false')) return false;
    return !listOf(node.element, 'eventDefinitions').some((definition) => this.model.isA(definition, 'bpmn:ErrorEventDefinition'));
  }

  private drawEventIcons(g: SVGGElement, node: SceneNode, color: string, kind?: string): void {
    const resolver = this.iconResolver;
    if (!resolver) return;
    const x = (node.width - EVENT_ICON_SIZE) / 2;
    const y = (node.height - EVENT_ICON_SIZE) / 2;
    const def = listOf(node.element, 'eventDefinitions')[0];
    let defKey = def ? toLocalName(def.type) : undefined;
    // BPMN draws a throwing (end) event's symbol filled: the host may name that variant under `<definition>:end`.
    if (defKey && kind === 'end' && resolver(`${defKey}:end`, def)) defKey = `${defKey}:end`;
    let centreTaken = false;
    // A glyph the host names for the element itself, a schema event type's icon (`meta.icon` on an
    // `IntermediateCatchEvent` wrapper, such as a rest's), says more than its definition's, so it wins:
    // a rest is drawn as a rest, not as the timer that says how long it lasts.
    const typeKey = toLocalName(node.type);
    if (typeKey && resolver(typeKey, node.element)) {
      drawIcon(g, typeKey, x, y, EVENT_ICON_SIZE, color, resolver, node.element);
      centreTaken = true;
    } else if (defKey && resolver(defKey, def)) {
      drawIcon(g, defKey, x, y, EVENT_ICON_SIZE, color, resolver, def);
      centreTaken = true;
    }
    // Attribute badges (consent form, redirect) take the centre of a plain event;
    // once a glyph sits there they move to the top-right rim, like on other shapes.
    if (centreTaken) this.drawOverlayIcons(g, node, color, -2, -2);
    else {
      for (const key of overlayIconsOf(this.model, node.element)) {
        if (resolver(key)) drawIcon(g, key, x, y, EVENT_ICON_SIZE, color, resolver);
      }
    }
  }

  /** Schema-attribute badges in the top-right corner, stacking leftward. */
  private drawOverlayIcons(g: SVGGElement, node: SceneNode, color: string, inset = OVERLAY_ICON_INSET, y = OVERLAY_ICON_Y): void {
    const resolver = this.iconResolver;
    if (!resolver) return;
    let x = node.width - OVERLAY_ICON_SIZE - inset;
    for (const key of overlayIconsOf(this.model, node.element)) {
      if (!resolver(key)) continue;
      drawIcon(g, key, x, y, OVERLAY_ICON_SIZE, color, resolver);
      x -= OVERLAY_ICON_SIZE + OVERLAY_ICON_GAP;
    }
  }

  private drawDataIcons(g: SVGGElement, node: SceneNode, color: string): void {
    const resolver = this.iconResolver;
    if (!resolver) return;
    const key = (isDataStore(node.type) && formatIconOf(this.model, node.element)) || toLocalName(node.type);
    if (!key) return;
    // A data store's glyph is centred on the cylinder's body, below the rim.
    const cy = isDataStore(node.type) ? (2 * dataStoreRim(node.height) + node.height) / 2 : node.height / 2;
    const def = resolver(key, node.element);
    if (!def) return;
    const size = DATA_ICON_SIZE;
    // An image keeps its own shape, so a logotype is fitted to a band across the body; a glyph is square.
    if ('href' in def) drawImageIcon(g, def, 4, cy - size / 2, node.width - 8, size, color, key);
    else drawIcon(g, key, (node.width - size) / 2, cy - size / 2, size, color, resolver, node.element);
  }

  private drawGatewayGlyph(g: SVGGElement, node: SceneNode, color: string): void {
    const key = toLocalName(node.type);
    const cx = node.width / 2;
    const cy = node.height / 2;
    if (key && this.iconResolver?.(key, node.element)) {
      drawIcon(g, key, cx - 10, cy - 10, 20, color, this.iconResolver, node.element);
      return;
    }
    const line = (d: string): void => {
      appendNew(g, 'path', { d, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linecap': 'round' });
    };
    switch (node.type) {
      case BPMN.ExclusiveGateway:
        if (node.isMarkerVisible !== false) line(`M${cx - 6},${cy - 6} L${cx + 6},${cy + 6} M${cx + 6},${cy - 6} L${cx - 6},${cy + 6}`);
        break;
      case BPMN.ParallelGateway:
        line(`M${cx - 8},${cy} L${cx + 8},${cy} M${cx},${cy - 8} L${cx},${cy + 8}`);
        break;
      case BPMN.InclusiveGateway:
        appendNew(g, 'circle', { cx, cy, r: 8, fill: 'none', stroke: color, 'stroke-width': 2 });
        break;
      case BPMN.ComplexGateway:
        line(`M${cx - 7},${cy} L${cx + 7},${cy} M${cx},${cy - 7} L${cx},${cy + 7} M${cx - 5},${cy - 5} L${cx + 5},${cy + 5} M${cx + 5},${cy - 5} L${cx - 5},${cy + 5}`);
        break;
      case BPMN.EventBasedGateway:
        appendNew(g, 'circle', { cx, cy, r: 9, fill: 'none', stroke: color, 'stroke-width': 1.5 });
        appendNew(g, 'circle', { cx, cy, r: 6, fill: 'none', stroke: color, 'stroke-width': 1.5 });
        break;
      default:
        break;
    }
  }

  /** Bottom-centre activity markers, in the row `CHROME.foot` keeps clear; on one `row` with the name, at its right end, left of the badges. */
  private drawMarkers(g: SVGGElement, node: SceneNode, color: string, row: boolean): void {
    const markers = activityMarkers(this.model.metamodel.catalog, node);
    if (markers.length === 0) return;
    const gap = 4;
    const y = row ? (node.height - MARKER_SIZE) / 2 : node.height - MARKER_SIZE - 4;
    const startX = row ? node.width - this.glyphReach(node).row : (node.width - markers.length * MARKER_SIZE - (markers.length - 1) * gap) / 2;
    markers.forEach((marker, i) => {
      drawIcon(g, marker, startX + i * (MARKER_SIZE + gap), y, MARKER_SIZE, color, this.iconResolver, node.element);
    });
  }

  /**
   * A pool of several participant instances marks them at the foot of its own title band, the strip the
   * rotated name runs up, which no lane reaches. BPMN puts participant multiplicity at the pool's bottom
   * centre, where it sits under the bottom lane and reads as that lane's, and lanes carry no markers of
   * their own to tell it apart. The bars stay upright, so it is the parallel marker a step carries,
   * and `×N` under them (`participantMultiplicity/@maximum`) says how many instances that is.
   * Returns the band length it takes, which the name gives up.
   */
  private drawBandMarker(g: SVGGElement, node: SceneNode, color: string): number {
    const instances = participantInstances(node.element);
    if (node.type !== BPMN.Participant || instances < 2) return 0;
    const centre = Math.min(PARTICIPANT_BAND, node.width) / 2;
    const y = node.height - MARKER_SIZE - LINE_HEIGHT - BAND_MARKER_GAP;
    drawIcon(g, 'parallel', centre - MARKER_SIZE / 2, y, MARKER_SIZE, color, this.iconResolver, node.element);
    append(g, textLine(this.doc, `×${instances}`, centre, y + MARKER_SIZE + LINE_HEIGHT / 2,
      { fontSize: FONT.band, color: inkOf(node), weight: WEIGHT.internal }));
    return MARKER_SIZE + LINE_HEIGHT + 2 * BAND_MARKER_GAP;
  }

  /** A pool drawn closed has no band: its multiplicity marker sits at the bottom centre, where BPMN puts it, the count beside it. */
  private drawPoolMarker(g: SVGGElement, node: SceneNode, color: string): void {
    const instances = participantInstances(node.element);
    if (instances < 2) return;
    const count = `×${instances}`;
    const width = MARKER_SIZE + BAND_MARKER_GAP + textWidth(count, FONT.band);
    const x = (node.width - width) / 2;
    const y = node.height - MARKER_SIZE - BAND_MARKER_GAP;
    drawIcon(g, 'parallel', x, y, MARKER_SIZE, color, this.iconResolver, node.element);
    append(g, textLine(this.doc, count, x + width - textWidth(count, FONT.band) / 2, y + MARKER_SIZE / 2,
      { fontSize: FONT.band, color: inkOf(node), weight: WEIGHT.internal }));
  }

  /** A group's caption lives on its `bpmn:CategoryValue`, centred on the top edge. */
  private drawGroupLabel(g: SVGGElement, node: SceneNode, color: string): void {
    const value = this.model.get(idsIn(node.element.categoryValueRef)[0])?.value;
    if (typeof value !== 'string' || !value) return;
    drawBandText(g, value, node.width / 2, 10, node.width, color, FONT.external, WEIGHT.external, node.font);
  }

  private drawAnnotationText(g: SVGGElement, node: SceneNode, content: string, color: string): void {
    if (!content) return;
    const width = Math.max(1, node.width - 2 * ANNOTATION_PADDING);
    const lines = wrap(content, width + 8, FONT.annotation, 20);
    const at = alignedX(ANNOTATION_PADDING, width, node.font?.align ?? 'left');
    const style = styled({ fontSize: FONT.annotation, color, anchor: at.anchor, family: NOTE_FONT }, node.font);
    lines.forEach((line, i) => append(g, textLine(this.doc, line, at.x, ANNOTATION_PADDING + (i + 0.5) * LINE_HEIGHT, style)));
  }

  /** The name, rotated up the title band and centred in the length the band's marker leaves it. */
  private drawParticipantLabel(g: SVGGElement, node: SceneNode, name: string, color: string, markerRoom = 0): void {
    if (!name) return;
    const x = PARTICIPANT_BAND / 2;
    const room = node.height - markerRoom;
    const y = room / 2;
    const text = textLine(this.doc, markerRoom > 0 ? fit(name, room, FONT.internal) : name, x, y,
      styled({ fontSize: FONT.internal, color, weight: WEIGHT.internal }, node.font));
    attr(text, { transform: `rotate(-90, ${x}, ${y})`, 'dominant-baseline': 'central' });
    append(g, text);
  }

  /** Two participant bands around the task's own name band. */
  private drawChoreography(g: SVGGElement, node: SceneNode, style: ShapeStyle, name: string): void {
    const { width, height } = node;
    const bandHeight = choreographyBandHeight(height);
    const { stroke, fill } = style;
    const bands = bandsOf(this.model, node.element);
    const receivingFill = node.fill ? shade(node.fill) : INK.band;
    const topFill = bands.initiator === 'top' ? INK.fill : receivingFill;
    const bottomFill = bands.initiator === 'bottom' ? INK.fill : receivingFill;

    appendNew(g, 'rect', { x: 0, y: 0, rx: CORNER_RADIUS, ry: CORNER_RADIUS, width, height, fill, stroke: 'none' });
    appendNew(g, 'path', { d: bandPath(width, bandHeight, height, 'top'), fill: topFill, stroke: 'none', 'data-band': 'top' });
    appendNew(g, 'path', { d: bandPath(width, bandHeight, height, 'bottom'), fill: bottomFill, stroke: 'none', 'data-band': 'bottom' });
    for (const y of [bandHeight, height - bandHeight]) {
      appendNew(g, 'line', { x1: 0, y1: y, x2: width, y2: y, stroke, 'stroke-width': 1 });
    }
    appendNew(g, 'rect', {
      x: 0, y: 0, rx: CORNER_RADIUS, ry: CORNER_RADIUS, width, height, fill: 'none', stroke, 'stroke-width': STROKE_WIDTH,
    });
    // The names on the bands are the task's text too, so its stroke and font paint them as they paint its name.
    drawBandText(g, bands.top, width / 2, bandHeight / 2, width, inkOf(node), FONT.band, WEIGHT.external, node.font);
    drawBandText(g, bands.bottom, width / 2, height - bandHeight / 2, width, inkOf(node), FONT.band, WEIGHT.external, node.font);
    if (name) {
      const inner = append(g, group(this.doc, 0, bandHeight));
      drawInternalLabel(inner, { ...node, height: height - 2 * bandHeight } as SceneNode, name, inkOf(node), this.glyphReach(node));
    }
  }
}

/** The line a flow of `type` is drawn as along `waypoints`, minted in `doc`: its dashes and markers, hopping `jumps`. */
function linePath(
  doc: Document, cssClass: string, type: string, waypoints: readonly Point[], stroke: string | undefined,
  { jumps = [], element, isDefault = false }: { jumps?: readonly (readonly Span[])[]; element?: Element; isDefault?: boolean } = {},
): SVGPathElement {
  return create(doc, 'path', {
    class: cssClass,
    d: roundedPathData(waypoints, EDGE_CORNER_RADIUS, jumps),
    'data-waypoints': waypoints.map((p) => `${p.x},${p.y}`).join(' '),
    fill: 'none',
    stroke: stroke ?? INK.stroke,
    'stroke-width': STROKE_WIDTH,
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round',
    'stroke-dasharray': edgeDashArray(type),
    'marker-end': markerEndFor(type, element),
    'marker-start': markerStartFor(type, isDefault),
  });
}

/**
 * A link the file does not hold: the line of the flow it stands for, joining the ends it names, with no id and out of
 * the pointer's way.
 */
function drawImpliedLink(doc: Document, link: ImpliedLink): SVGGElement {
  const g = group(doc, 0, 0, { class: 'sf-implied', 'data-source': link.source.id, 'data-target': link.target.id, 'pointer-events': 'none' });
  append(g, linePath(doc, 'sf-implied-line', link.type, link.waypoints, link.stroke));
  return g;
}

/**
 * Straight runs joined by quarter-arc corners, hopping over `jumps` (per segment, from
 * `lineJumps`) with a semicircle; the waypoints stay the geometry.
 */
function roundedPathData(
  waypoints: readonly Point[], radius = EDGE_CORNER_RADIUS, jumps: readonly (readonly Span[])[] = [],
): string {
  if (waypoints.length === 0) return '';
  let d = `M ${round(waypoints[0].x)} ${round(waypoints[0].y)}`;
  for (let i = 0; i < waypoints.length - 1; i += 1) {
    const from = waypoints[i];
    const to = waypoints[i + 1];
    const dir = direction(from, to);
    // A jump bumps upward on a horizontal run (rightward on a vertical one): clockwise when heading right or down.
    const sweep = dir.x < 0 || (dir.x === 0 && dir.y < 0) ? 0 : 1;
    for (const [start, end] of jumps[i] ?? []) {
      const r = (end - start) / 2;
      d += ` L ${round(from.x + dir.x * start)} ${round(from.y + dir.y * start)}`
        + ` A ${round(r)} ${round(r)} 0 0 ${sweep} ${round(from.x + dir.x * end)} ${round(from.y + dir.y * end)}`;
    }
    const next = waypoints[i + 2];
    if (!next) break;
    const r = Math.min(radius, Math.hypot(to.x - from.x, to.y - from.y) / 2, Math.hypot(next.x - to.x, next.y - to.y) / 2);
    const outDir = direction(to, next);
    const cross = dir.x * outDir.y - dir.y * outDir.x;
    if (r <= 0 || Math.abs(cross) < 1e-6) {
      d += ` L ${round(to.x)} ${round(to.y)}`;
      continue;
    }
    d += ` L ${round(to.x - dir.x * r)} ${round(to.y - dir.y * r)}`
      + ` A ${round(r)} ${round(r)} 0 0 ${cross > 0 ? 1 : 0} ${round(to.x + outDir.x * r)} ${round(to.y + outDir.y * r)}`;
  }
  if (waypoints.length === 1) return d;
  const last = waypoints[waypoints.length - 1];
  return `${d} L ${round(last.x)} ${round(last.y)}`;
}

function direction(a: Point, b: Point): Point {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return length < 1e-6 ? { x: 0, y: 0 } : { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function edgeDashArray(type: string): string | null {
  if (type === BPMN.MessageFlow) return '8,6';
  if (type === BPMN.Association || isDataAssociationType(type)) return '2,5';
  return null;
}

function isDefaultFlow(edge: SceneEdge): boolean {
  return edge.type === BPMN.SequenceFlow && !!edge.source && idsIn(edge.source.element.default)[0] === edge.id;
}

function markerIdFor(type: string): string {
  if (type === BPMN.MessageFlow) return 'sf-arrow-message';
  if (EDGE_TYPES.has(type) && type !== BPMN.SequenceFlow) return 'sf-arrow-open';
  return 'sf-arrow-sequence';
}

/** A plain association is arrowless unless directed; everything else points somewhere. */
export function markerEndFor(type: string, element?: Element): string | null {
  if (type === BPMN.Association) {
    const dir = element?.associationDirection;
    if (dir !== 'One' && dir !== 'Both') return null;
  }
  return `url(#${markerIdFor(type)})`;
}

export function markerStartFor(type: string, isDefault = false): string | null {
  if (type === BPMN.MessageFlow) return 'url(#sf-marker-message-start)';
  return isDefault ? 'url(#sf-marker-default)' : null;
}

export function ensureArrowMarkers(defs: SVGDefsElement): void {
  if (defs.querySelector('#sf-arrow-sequence')) return;
  const doc = defs.ownerDocument;
  defs.appendChild(makeArrow(doc, 'sf-arrow-sequence', true));
  defs.appendChild(makeArrow(doc, 'sf-arrow-message', false));
  defs.appendChild(makeArrow(doc, 'sf-arrow-open', false));
  const slash = marker(doc, 'sf-marker-default', 0, 5);
  appendNew(slash, 'path', { d: 'M3,2 L7,8', fill: 'none', stroke: 'context-stroke', 'stroke-width': 1.5 });
  defs.appendChild(slash);
  // BPMN's message flow starts with a hollow circle. Its paint is an attribute, like every other colour the
  // renderer draws: an exported SVG carries no stylesheet, and a CSS variable there would fill it black.
  const circle = marker(doc, 'sf-marker-message-start', 1.5, 5);
  appendNew(circle, 'circle', { cx: 5, cy: 5, r: 3, fill: INK.fill, stroke: 'context-stroke', 'stroke-width': 1 });
  defs.appendChild(circle);
}

function marker(doc: Document, id: string, refX: number, refY: number): SVGMarkerElement {
  return create(doc, 'marker', {
    id, markerWidth: 10, markerHeight: 10, refX, refY, orient: 'auto', markerUnits: 'userSpaceOnUse',
  }) as SVGMarkerElement;
}

function makeArrow(doc: Document, id: string, filled: boolean): SVGMarkerElement {
  const m = marker(doc, id, 8, 5);
  appendNew(m, 'path', {
    d: 'M1,2 L9,5 L1,8 Z', fill: filled ? 'context-stroke' : 'none', stroke: 'context-stroke', 'stroke-width': 1, 'stroke-linejoin': 'round',
  });
  return m;
}

export interface PreviewStyle {
  dash?: string | null;
  markerEnd?: string | null;
  markerStart?: string | null;
}

/** A transient line for a gesture preview, minted in `doc`, or `undefined` when `points` is not a line. */
export function previewEdge(doc: Document, points: readonly Point[], cssClass: string, style: PreviewStyle = {}): SVGPathElement | undefined {
  if (points.length < 2) return undefined;
  return create(doc, 'path', {
    class: `sf-preview-line ${cssClass}`,
    d: roundedPathData(points),
    'data-waypoints': points.map((p) => `${p.x},${p.y}`).join(' '),
    'stroke-dasharray': style.dash ?? null,
    'marker-end': style.markerEnd ?? null,
    'marker-start': style.markerStart ?? null,
  }) as SVGPathElement;
}
