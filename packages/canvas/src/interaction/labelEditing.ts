/**
 * Inline label editing: a `<textarea>` overlay over the text being edited, transparent over a shape's own name and
 * a small box over an external caption or a choreography band. Enter commits, Escape abandons.
 */

import { isPastedImage } from '@core/model/pastedImages.ts';
import { extensionTypeOf } from '@core/model/index.ts';
import { bandsOf, isChoreographyTask, participantRefs } from '@canvas/study/choreography.ts';
import type { StudyModel } from '@core/model/index.ts';
import { hasExternalLabel } from '@canvas/study/labels.ts';
import { nameOf } from '@canvas/study/elements.ts';
import type { Bounds, Point, SceneEdge, SceneElement, SceneNode, TextAlign } from '@canvas/study/scene.ts';
import { edgeLabelBox, FONT, LINE_HEIGHT, nodeLabelBox, textWidth, wrap } from '@canvas/study/text.ts';
import { familyOf, internalLabelRegion, LABEL_FONT, NO_GLYPHS, WEIGHT, type GlyphReach } from '@canvas/render/labels.ts';
import { byLetters, measureIn, type Measure } from '@canvas/render/measure.ts';
import { choreographyBandHeight } from '@core/document/outline.ts';
import type { Viewport } from '@canvas/view/viewport.ts';

export type LabelBand = 'name' | 'top' | 'bottom';
export type LabelPlacement = 'internal' | 'external';

export interface LabelEditingOptions {
  container: HTMLElement;
  viewport: Viewport;
  /** Writes the edited text through the study: the element's name, or the participant its `top` or `bottom` band shows. Its commit redraws what the text changes. */
  rename: (element: SceneNode | SceneEdge, band: LabelBand, text: string) => boolean;
  /** The study model the edited elements are in, which says what a band shows. */
  model: () => StudyModel;
  /** How far the glyphs beside a shape's name reach in, as it is drawn (`Renderer.glyphReach`). */
  glyphReach: (node: SceneNode) => GlyphReach;
  restoreFocus?: () => void;
  /** An edit opened or closed on `element`: the host hides its drawn text while the transparent editor stands in for it. */
  onEditing?: (element: SceneNode | SceneEdge, editing: boolean) => void;
}

export interface LabelEditingSession {
  element: SceneNode | SceneEdge;
  band: LabelBand;
  initial: string;
  bounds: LabelBounds;
}

/** Where a label's text is, and how a name inside its shape is aligned there. */
type LabelBounds = Bounds & { align?: TextAlign };

const MIN_INTERNAL_PX = { width: 40, height: 16 };
const MIN_EXTERNAL_PX = { width: 14, height: 14 };
const EMPTY_EXTERNAL_WIDTH = 90;
/** The two sides of `.sf-label-editor-internal`'s padding (`view/theme.ts`). */
const EDITOR_SIDE_PADDING = 8;

function labelPlacement(element: SceneNode | SceneEdge): LabelPlacement {
  if (element.kind === 'node' && isChoreographyTask(element)) return 'internal';
  return hasExternalLabel(element) ? 'external' : 'internal';
}

function choreographyBandAt(node: SceneNode, point: Point): LabelBand {
  const band = choreographyBandHeight(node.height);
  const rel = point.y - node.y;
  if (rel <= band) return extensionTypeOf(node.element) !== undefined ? 'name' : 'top';
  if (rel >= node.height - band) return 'bottom';
  return 'name';
}

/** The diagram-space region the text of `band` occupies; `reach` is how far the glyphs around the name reach in, and
 *  `measure` how the drawing finds a line's width beside them. */
export function labelBounds(element: SceneNode | SceneEdge, band: LabelBand, reach = NO_GLYPHS, measure: Measure = byLetters): LabelBounds {
  if (element.kind === 'edge') return element.label ?? edgeLabelBox(element, nameOf(element.element) || 'x');
  const node = element;
  if (isChoreographyTask(node)) {
    const h = choreographyBandHeight(node.height);
    if (band === 'top') return { x: node.x, y: node.y, width: node.width, height: h };
    if (band === 'bottom') return { x: node.x, y: node.y + node.height - h, width: node.width, height: h };
    // The name is captioned inside the middle band, laid out like a task's (`renderer.ts drawChoreography`);
    // a typed one naming no party is drawn as a plain task and captions the whole box.
    const plain = extensionTypeOf(node.element) !== undefined && participantRefs(node.element).length === 0;
    const region = internalLabelRegion(plain ? node : { ...node, height: node.height - 2 * h }, nameOf(node.element), reach, measure);
    return { ...region, x: node.x + region.x, y: node.y + (plain ? 0 : h) + region.y };
  }
  if (hasExternalLabel(node)) return node.label ?? nodeLabelBox(node, nameOf(node.element) || 'x');
  const region = internalLabelRegion(node, nameOf(node.element), reach, measure);
  return { ...region, x: node.x + region.x, y: node.y + region.y };
}

function fontSizeFor(element: SceneNode | SceneEdge, band: LabelBand): number {
  if (element.kind === 'edge') return FONT.external;
  if (isChoreographyTask(element)) return band === 'name' ? FONT.internal : FONT.band;
  return hasExternalLabel(element) ? FONT.external : FONT.internal;
}

/** An external editor is sized tight to `text`, centred on the label region. */
function editorBounds(element: SceneNode | SceneEdge, band: LabelBand, text: string, minWidth: number): Bounds {
  const region = labelBounds(element, band);
  if (labelPlacement(element) === 'internal') return region;
  const fontSize = fontSizeFor(element, band);
  const lines = text.split(/\r?\n/);
  const width = Math.max(minWidth, ...lines.map((line) => textWidth(line, fontSize)));
  const height = Math.max(1, lines.length) * LINE_HEIGHT;
  return { x: region.x + region.width / 2 - width / 2, y: region.y + region.height / 2 - height / 2, width, height };
}

export class LabelEditing {
  private readonly options: LabelEditingOptions;
  private session?: LabelEditingSession;
  private input?: HTMLTextAreaElement;
  private closing = false;
  private readonly onKeyDown = (ev: Event) => this.handleKeyDown(ev as KeyboardEvent);
  private readonly onBlur = () => {
    if (!this.closing) this.complete();
  };
  private readonly onInput = () => {
    if (this.session && this.input) this.place(this.input, this.session, this.input.value);
  };

  constructor(options: LabelEditingOptions) {
    this.options = options;
  }

  isActive(): boolean {
    return !!this.session;
  }

  getSession(): LabelEditingSession | undefined {
    return this.session;
  }

  setValue(text: string): void {
    if (this.input) this.input.value = text;
  }

  reset(): void {
    this.cancel();
  }

  /** Open the editor over `target`'s text; a label edits the element it names. */
  activate(target: SceneElement, options: { band?: LabelBand; at?: Point } = {}): boolean {
    if (this.session) this.complete();
    const element = target.kind === 'label' ? target.owner : target;
    if (isPastedImage(element.element)) return false;
    const band: LabelBand = element.kind === 'node' && isChoreographyTask(element)
      ? (options.band ?? (options.at ? choreographyBandAt(element, options.at) : 'name'))
      : 'name';
    const initial = this.textOf(element, band);
    const reach = element.kind === 'node' ? this.options.glyphReach(element) : NO_GLYPHS;
    const measure = measureIn(this.options.container.ownerDocument);
    const session: LabelEditingSession = { element, band, initial, bounds: labelBounds(element, band, reach, measure) };
    this.session = session;
    this.options.onEditing?.(element, true);
    this.input = this.createInput(session);
    return true;
  }

  complete(): boolean {
    const session = this.session;
    const value = this.input?.value ?? '';
    if (!session) return false;
    this.close();
    return this.write(session, value).length > 0;
  }

  cancel(): void {
    const session = this.session;
    if (!session) return;
    this.close();
  }

  private close(): void {
    this.closing = true;
    const session = this.session;
    if (session) this.options.onEditing?.(session.element, false);
    const input = this.input;
    if (input) {
      input.removeEventListener('keydown', this.onKeyDown);
      input.removeEventListener('input', this.onInput);
      input.removeEventListener('blur', this.onBlur);
      input.parentNode?.removeChild(input);
    }
    this.input = undefined;
    this.session = undefined;
    this.closing = false;
  }

  private textOf(element: SceneNode | SceneEdge, band: LabelBand): string {
    if (band === 'name') return nameOf(element.element);
    const bands = bandsOf(this.options.model(), element.element);
    return band === 'top' ? bands.top : bands.bottom;
  }

  private write(session: LabelEditingSession, value: string): SceneElement[] {
    const element = session.element;
    if (session.band !== 'name' && element.kind !== 'node') return [];
    return this.options.rename(element, session.band, value.trim()) ? [element] : [];
  }

  private createInput(session: LabelEditingSession): HTMLTextAreaElement {
    const { container } = this.options;
    const doc = container.ownerDocument;
    const placement = labelPlacement(session.element);
    const input = doc.createElement('textarea');
    input.className = `sf-label-editor sf-label-editor-${placement}`;
    input.setAttribute('data-element-id', session.element.id);
    input.setAttribute('data-band', session.band);
    input.value = session.initial;
    input.rows = 1;
    input.spellcheck = false;
    if (container.style.position === '') container.style.position = 'relative';
    const font = session.band === 'name' ? session.element.font : undefined;
    Object.assign(input.style, {
      fontFamily: session.band === 'name' ? familyOf(session.element.type) : LABEL_FONT,
      fontSize: `${fontSizeFor(session.element, session.band) * this.scale()}px`,
      fontWeight: font?.bold ? '700' : placement === 'internal' ? WEIGHT.internal : WEIGHT.external,
      fontStyle: font?.italic ? 'italic' : '',
      textAlign: session.bounds.align ?? font?.align ?? '',
      color: session.element.font?.color ?? session.element.stroke ?? '',
    });
    this.place(input, session, session.initial);
    input.addEventListener('keydown', this.onKeyDown);
    input.addEventListener('input', this.onInput);
    input.addEventListener('blur', this.onBlur);
    container.appendChild(input);
    input.focus?.();
    input.setSelectionRange?.(session.initial.length, session.initial.length);
    return input;
  }

  private place(input: HTMLTextAreaElement, session: LabelEditingSession, text: string): void {
    const { element, band } = session;
    const placement = labelPlacement(element);
    const bounds = placement === 'internal'
      ? session.bounds
      : editorBounds(element, band, text, session.initial === '' ? EMPTY_EXTERNAL_WIDTH : MIN_EXTERNAL_PX.width);
    const min = placement === 'internal' ? MIN_INTERNAL_PX : MIN_EXTERNAL_PX;
    const box = this.options.viewport.getAbsoluteBBox(bounds);
    const host = this.options.container.getBoundingClientRect();
    const width = Math.max(min.width, box.width);
    const height = Math.max(min.height, box.height);
    Object.assign(input.style, {
      left: `${box.x - host.left + (box.width - width) / 2}px`,
      top: `${box.y - host.top + (box.height - height) / 2}px`,
      width: `${width}px`,
      height: `${height}px`,
      ...(placement === 'internal' ? { paddingTop: `${this.centeringPad(input, text, width, height)}px` } : {}),
    });
  }

  /** The top padding that centres `text` as the editor wraps it, so a name of several lines holds still when it opens. */
  private centeringPad(input: HTMLTextAreaElement, text: string, width: number, height: number): number {
    const fontSize = parseFloat(input.style.fontSize) || 12;
    const lines = text.split(/\r?\n/).reduce((count, line) => count + Math.max(1, wrap(line, width - EDITOR_SIDE_PADDING, fontSize, Infinity).length), 0);
    return Math.max(6, (height - lines * fontSize * 1.2) / 2);
  }

  private scale(): number {
    const scale = this.options.viewport.getViewbox().scale;
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
  }

  private handleKeyDown(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      this.cancel();
      this.options.restoreFocus?.();
      return;
    }
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey) {
      ev.preventDefault();
      ev.stopPropagation();
      this.complete();
      this.options.restoreFocus?.();
    }
  }
}
