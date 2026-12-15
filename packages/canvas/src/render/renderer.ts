import { BPMN } from '@core/constants.ts';
import { categoryOf, choreographyBandHeight, isDataStore, PARTICIPANT_BAND } from '@core/document/outline.ts';
import { isPastedImage } from '@core/model/pastedImages.ts';
import type { Element, StudyModel } from '@core/model/index.ts';
import type { TypeCatalog } from '@core/notation/index.ts';

import { bandsOf } from '@canvas/study/choreography.ts';
import { normalizeColor } from '@canvas/study/color.ts';
import { drawnNameOf, idsIn, listOf, nameOf } from '@canvas/study/elements.ts';
import { impliedLinks } from '@canvas/study/implied.ts';
import type { Point, Scene, SceneEdge, SceneElement, SceneLabel, SceneNode } from '@canvas/study/scene.ts';
import { depthOf, isHidden, zRankOf } from '@canvas/study/tree.ts';
import { drawImpliedLink, isDefaultFlow, linePath, roundedPathData } from '@canvas/render/edges.ts';
import { Glyphs } from '@canvas/render/glyphs.ts';
import type { IconResolver } from '@canvas/render/icons.ts';
import { boxesMeet, extentOf, EDGE_CORNER_RADIUS, lineJumps, type Box, type Span } from '@canvas/render/jumps.ts';
import {
  alignedX,
  CHROME,
  drawBandText,
  drawInternalLabel,
  drawLabel,
  inkOf,
  isOneRow,
  NOTE_FONT,
  styled,
  textLine,
  WEIGHT,
} from '@canvas/render/labels.ts';
import { measureIn } from '@canvas/render/measure.ts';
import { fit, FONT, LINE_HEIGHT, wrap } from '@canvas/study/text.ts';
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
  STROKE_WIDTH,
  type EventKind,
  type ShapeStyle,
} from '@canvas/render/shapes.ts';
import { append, appendNew, attr, group, remove } from '@canvas/render/svg.ts';
import { INK } from '@canvas/view/theme.ts';

const THICK_ACTIVITY = new Set<string>([BPMN.CallActivity, BPMN.Transaction]);

/** A lane reaching a sub-process's foot leaves its marker row clear; a pool's multiplicity is in its title band, which no lane covers. */
function footRoom(catalog: TypeCatalog, node: SceneNode): number {
  const owner = node.parent;
  if (node.type !== BPMN.Lane || !owner || activityMarkers(catalog, owner).length === 0) return 0;
  return node.y + node.height >= owner.y + owner.height - 1 ? CHROME.foot : 0;
}

const ANNOTATION_PADDING = 7;

function eventKind(node: SceneNode): EventKind {
  switch (node.type) {
    case BPMN.EndEvent: return 'end';
    case BPMN.IntermediateThrowEvent: return 'intermediateThrow';
    case BPMN.IntermediateCatchEvent: return 'intermediateCatch';
    case BPMN.BoundaryEvent: return 'boundary';
    default: return 'start';
  }
}

/** Lightness down by `amount` at the same HSL saturation, so a pale red deepens to a red rather than greying. */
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
  readonly glyphs: Glyphs;
  /** Each drawn edge's box when its jumps were last cut, by id; and the boxes of erased edges, whose crossings go. */
  private readonly jumpBoxes = new Map<string, Box>();
  private readonly vacated: Box[] = [];
  /** While a whole scene is drawn, the jumps wait for one pass at the end. */
  private drawingScene = false;
  /** The groups of the links drawn last that the file does not hold. */
  private implied: SVGGElement[] = [];
  /** Elements are minted before they have a parent to take a document from. */
  private readonly doc: Document;

  constructor(doc: Document, options: RendererOptions = {}) {
    this.doc = doc;
    this.glyphs = new Glyphs(doc, options.iconResolver, () => this.model);
  }

  /** The name drawn for `element` ({@link drawnNameOf}); the model keeps the raw name. */
  private nameOf(element: Element): string {
    return this.scene ? drawnNameOf(this.scene.model, element) : nameOf(element);
  }

  private get model(): StudyModel {
    return this.scene!.model;
  }

  /** The scene drawn from. */
  get drawing(): Scene | undefined {
    return this.scene;
  }

  /** In paint order, with the links the file does not hold. */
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

  /** Each link goes where a flow between the same ends would paint (`zRankOf`): over the lanes it crosses, under the shapes it joins. */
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
        this.glyphs.drawEventIcons(g, node, style.stroke, kind);
        break;
      }
      case 'task': {
        drawTask(g, node.width, node.height, style, THICK_ACTIVITY.has(node.type));
        this.glyphs.drawGlyphsAndName(g, node, name, iconColor, style.stroke);
        break;
      }
      case 'gateway':
        drawDiamond(g, node.width, node.height, style);
        this.glyphs.drawGatewayGlyph(g, node, style.stroke);
        this.glyphs.drawOverlayIcons(g, node, iconColor);
        break;
      case 'data':
        if (isDataStore(node.type)) drawDataStore(g, node.width, node.height, style);
        else drawDataObject(g, node.width, node.height, style);
        this.glyphs.drawDataIcons(g, node, iconColor);
        this.glyphs.drawOverlayIcons(g, node, iconColor);
        break;
      case 'choreography': {
        if (this.glyphs.drawsBands(node)) {
          // Bands name the parties; the type glyph sits in the middle band, where the task's own name is.
          this.drawChoreography(g, node, style, name);
          const band = choreographyBandHeight(node.height);
          const middle = { ...node, height: node.height - 2 * band } as SceneNode;
          const inner = append(g, group(this.doc, 0, band));
          this.glyphs.drawTypeGlyph(inner, middle, iconColor, style.stroke, isOneRow(middle, name, this.glyphs.glyphReach(node), measureIn(this.doc)));
          this.glyphs.drawOverlayIcons(g, node, iconColor);
        } else {
          // A typed one naming no party is the study's own participant's, drawn as the plain task it reads as;
          // a plain one keeps its default bands, which are its point.
          drawTask(g, node.width, node.height, style, false);
          this.glyphs.drawGlyphsAndName(g, node, name, iconColor, style.stroke);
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
          this.glyphs.drawPoolMarker(g, node, iconColor);
          drawInternalLabel(g, node, name, inkOf(node));
          break;
        }
        // A lane is painted after the container it divides, so it stops above that container's marker row.
        drawParticipant(g, node.width, node.height - footRoom(this.model.metamodel.catalog, node), style);
        this.drawParticipantLabel(g, node, name, inkOf(node), this.glyphs.drawBandMarker(g, node, iconColor));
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

  /** A crossing belongs to two edges, only one of them perhaps redrawn: re-cut each edge whose box meets a changed or erased one's. */
  refreshJumps(changed?: Iterable<SceneElement>): void {
    const edges = this.edges();
    const boxes = new Map(edges.map((edge) => [edge, extentOf(edge.waypoints)] as const));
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
    const box = boxes?.get(edge) ?? extentOf(edge.waypoints);
    const below: Point[][] = [];
    const above: Point[][] = [];
    let seen = false;
    for (const other of edges) {
      if (other === edge) seen = true;
      else if (boxesMeet(box, boxes?.get(other) ?? extentOf(other.waypoints)) && !isHidden(other, this.scope)) {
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

  /** `cancelActivity: false` leaves the activity running, except on an error boundary event, which always ends it. */
  private runsBeside(node: SceneNode): boolean {
    const { cancelActivity } = node.element;
    if (node.type !== BPMN.BoundaryEvent || (cancelActivity !== false && cancelActivity !== 'false')) return false;
    return !listOf(node.element, 'eventDefinitions').some((definition) => this.model.isA(definition, BPMN.ErrorEventDefinition));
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
      drawInternalLabel(inner, { ...node, height: height - 2 * bandHeight } as SceneNode, name, inkOf(node), this.glyphs.glyphReach(node));
    }
  }
}
