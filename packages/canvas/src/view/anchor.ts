import type { Bounds } from '@canvas/study/scene.ts';
import type { Insets } from '@canvas/view/viewport.ts';

/** How far an anchored host element sits right of the outline it follows, in screen pixels; and from the view's edge. */
const ANCHOR_GAP = 8;
const ANCHOR_MARGIN = 4;

export interface AnchorOptions {
  container: HTMLElement;
  /** How far the selection outline stands off a shape on screen. */
  outline: () => number;
  /** An element's box on screen; nothing for what the view does not draw. */
  screenBox: (id: string) => Bounds | undefined;
  /** What the host's own UI covers of the view. */
  insets?: () => Insets;
}

export class Anchor {
  private readonly options: AnchorOptions;
  private anchored?: { el: HTMLElement; ids: readonly string[]; side: 'right' | 'below' };
  /** Whether a gesture is under way: the element steps aside for it. */
  private gesturing = false;

  constructor(options: AnchorOptions) {
    this.options = options;
  }

  set(el: HTMLElement, ids: readonly string[] | null, side: 'right' | 'below'): void {
    this.anchored = ids ? { el, ids, side } : undefined;
    this.place();
  }

  gesture(active: boolean): void {
    this.gesturing = active;
    this.place();
  }

  place(): void {
    if (!this.anchored) return;
    const { el, ids, side } = this.anchored;
    const boxes = this.gesturing ? [] : ids.flatMap((id) => this.options.screenBox(id) ?? []);
    if (boxes.length === 0) {
      el.style.visibility = 'hidden';
      return;
    }
    const outline = this.options.outline();
    const left = Math.min(...boxes.map((box) => box.x)) - outline;
    const right = Math.max(...boxes.map((box) => box.x + box.width)) + outline;
    const top = Math.min(...boxes.map((box) => box.y)) - outline;
    const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + outline;
    // The view, less what the host's own panels cover of it.
    const view = this.options.container.getBoundingClientRect();
    const covered = { top: 0, right: 0, bottom: 0, left: 0, ...this.options.insets?.() };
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
}
