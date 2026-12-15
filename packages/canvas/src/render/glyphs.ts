import { BPMN } from '@core/constants.ts';
import { categoryOf, dataStoreRim, isDataStore, PARTICIPANT_BAND } from '@core/document/outline.ts';
import { readAttribute, type Element, type StudyModel } from '@core/model/index.ts';
import { attributeOverridesIn } from '@core/model/parameters.ts';
import { toLocalName } from '@core/naming.ts';

import { isTypedChoreography } from '@canvas/study/choreography.ts';
import { idsIn, listOf } from '@canvas/study/elements.ts';
import type { SceneNode } from '@canvas/study/scene.ts';
import { FONT, LINE_HEIGHT, textWidth } from '@canvas/study/text.ts';
import { drawIcon, drawIconText, drawImageIcon, type IconResolver } from '@canvas/render/icons.ts';
import { CHROME, drawInternalLabel, inkOf, isOneRow, textLine, WEIGHT, type GlyphReach } from '@canvas/render/labels.ts';
import { measureIn } from '@canvas/render/measure.ts';
import { activityMarkers, participantInstances } from '@canvas/render/shapes.ts';
import { append, appendNew } from '@canvas/render/svg.ts';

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

function schemaTypeOf(model: StudyModel, element: Element): string {
  return model.extensionType(element) ?? model.host(element);
}

/** The value of the attribute a type's `meta.glyph` names, lettered over the type icon; a custom icon replaces it. */
function iconGlyph(model: StudyModel, element: Element): string | undefined {
  const name = model.metamodel.catalog.getType(model.extensionType(element))?.meta?.glyph;
  if (typeof name !== 'string') return undefined;
  if (model.attribute(element, 'icon')) return undefined;
  // The value a run reads: the one the Parameters wired into the task set, else its own.
  const override = attributeOverridesIn(model, element).get(name);
  const value = override ? override.value : model.attributeOrDefault(element, name);
  if (typeof value !== 'string' || !value) return undefined;
  return value.toUpperCase();
}

function overlayIconsOf(model: StudyModel, element: Element): string[] {
  const keys: string[] = [];
  for (const attr of model.metamodel.catalog.instanceAttributesOf(schemaTypeOf(model, element))) {
    const icon = attr.meta?.icon;
    if (typeof icon === 'string' && icon && readAttribute(model, element, attr.name)) keys.push(icon);
  }
  return keys;
}

function formatIconOf(model: StudyModel, element: Element): string | undefined {
  const format = model.attributeOrDefault(element, 'format');
  if (typeof format !== 'string' || !format) return undefined;
  const { catalog } = model.metamodel;
  const enumeration = catalog.enumOf(catalog.attributeOf(schemaTypeOf(model, element), 'format')?.type);
  const icon = enumeration?.literals.find((literal) => literal.value === format)?.icon;
  return typeof icon === 'string' && icon ? icon : undefined;
}

/** Reads the study model afresh at each draw. */
export class Glyphs {
  private readonly doc: Document;
  private readonly iconResolver?: IconResolver;
  private readonly modelOf: () => StudyModel;

  constructor(doc: Document, iconResolver: IconResolver | undefined, modelOf: () => StudyModel) {
    this.doc = doc;
    this.iconResolver = iconResolver;
    this.modelOf = modelOf;
  }

  private get model(): StudyModel {
    return this.modelOf();
  }

  /** Glyphs in their corners and at the foot, or level with the name when the task is too short for that. */
  drawGlyphsAndName(g: SVGGElement, node: SceneNode, name: string, iconColor: string, stroke: string): void {
    const reach = this.glyphReach(node);
    const row = isOneRow(node, name, reach, measureIn(this.doc));
    this.drawTypeGlyph(g, node, iconColor, stroke, row);
    this.drawMarkers(g, node, iconColor, row);
    this.drawOverlayIcons(g, node, iconColor, OVERLAY_ICON_INSET, row ? (node.height - OVERLAY_ICON_SIZE) / 2 : OVERLAY_ICON_Y);
    drawInternalLabel(g, node, name, inkOf(node), reach);
  }

  /** The type glyph and the lettering over it, in the top-left corner or, on one `row` with the name, level with it. */
  drawTypeGlyph(g: SVGGElement, node: SceneNode, color: string, stroke: string, row: boolean): void {
    const y = row ? (node.height - TYPE_ICON.size) / 2 : TYPE_ICON.y;
    const key = toLocalName(node.type);
    if (key) drawIcon(g, key, TYPE_ICON.x, y, TYPE_ICON.size, color, this.iconResolver, node.element);
    drawIconText(g, iconGlyph(this.model, node.element), TYPE_ICON.x, y, TYPE_ICON.size, stroke);
  }

  /** Whether a choreography task draws its participant bands: a typed one naming no party reads as a plain task. */
  drawsBands(node: SceneNode): boolean {
    return !isTypedChoreography(this.model, node.element) || idsIn(node.element.participantRef).length > 0;
  }

  /** How far a task's glyphs reach in from its sides; a choreography task's badges sit in its top band, clear of its name. */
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

  drawEventIcons(g: SVGGElement, node: SceneNode, color: string, kind?: string): void {
    const resolver = this.iconResolver;
    if (!resolver) return;
    const x = (node.width - EVENT_ICON_SIZE) / 2;
    const y = (node.height - EVENT_ICON_SIZE) / 2;
    const def = listOf(node.element, 'eventDefinitions')[0];
    let defKey = def ? toLocalName(def.type) : undefined;
    // BPMN draws a throwing (end) event's symbol filled: the host may name that variant under `<definition>:end`.
    if (defKey && kind === 'end' && resolver(`${defKey}:end`, def)) defKey = `${defKey}:end`;
    let centreTaken = false;
    // A schema event type's own icon wins over its definition's: a rest draws as a rest, not as the timer that times it.
    const typeKey = toLocalName(node.type);
    if (typeKey && resolver(typeKey, node.element)) {
      drawIcon(g, typeKey, x, y, EVENT_ICON_SIZE, color, resolver, node.element);
      centreTaken = true;
    } else if (defKey && resolver(defKey, def)) {
      drawIcon(g, defKey, x, y, EVENT_ICON_SIZE, color, resolver, def);
      centreTaken = true;
    }
    // Badges take a plain event's centre; once a glyph holds it they move to the top-right rim.
    if (centreTaken) this.drawOverlayIcons(g, node, color, -2, -2);
    else {
      for (const key of overlayIconsOf(this.model, node.element)) {
        if (resolver(key)) drawIcon(g, key, x, y, EVENT_ICON_SIZE, color, resolver);
      }
    }
  }

  /** Schema-attribute badges in the top-right corner, stacking leftward. */
  drawOverlayIcons(g: SVGGElement, node: SceneNode, color: string, inset = OVERLAY_ICON_INSET, y = OVERLAY_ICON_Y): void {
    const resolver = this.iconResolver;
    if (!resolver) return;
    let x = node.width - OVERLAY_ICON_SIZE - inset;
    for (const key of overlayIconsOf(this.model, node.element)) {
      if (!resolver(key)) continue;
      drawIcon(g, key, x, y, OVERLAY_ICON_SIZE, color, resolver);
      x -= OVERLAY_ICON_SIZE + OVERLAY_ICON_GAP;
    }
  }

  drawDataIcons(g: SVGGElement, node: SceneNode, color: string): void {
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

  drawGatewayGlyph(g: SVGGElement, node: SceneNode, color: string): void {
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
  drawMarkers(g: SVGGElement, node: SceneNode, color: string, row: boolean): void {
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
   * At the bottom centre, where BPMN puts it, multiplicity reads as the bottom lane's, so it goes at the title band's
   * foot, which no lane reaches. Returns the length it takes from the name.
   */
  drawBandMarker(g: SVGGElement, node: SceneNode, color: string): number {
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
  drawPoolMarker(g: SVGGElement, node: SceneNode, color: string): void {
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
}
