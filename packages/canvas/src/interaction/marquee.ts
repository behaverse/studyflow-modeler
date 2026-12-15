/** A shift-drag's rubber band: what it touches shows as the selection while drawn, and is selected on release. */

import type { Selection } from '@canvas/interaction/selection.ts';
import { appendNew, remove } from '@canvas/render/svg.ts';
import { nodesIntersecting, normalizeRect } from '@canvas/study/hit.ts';
import type { Bounds, Point, Scene, SceneNode } from '@canvas/study/scene.ts';

const between = (a: Point, b: Point): Bounds => normalizeRect({ x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y });

export class Marquee {
  private readonly overlays: SVGGElement;
  private readonly selection: Selection;
  private rect?: SVGRectElement;

  constructor(overlays: SVGGElement, selection: Selection) {
    this.overlays = overlays;
    this.selection = selection;
  }

  /** `add` keeps the selection there is. */
  draw(a: Point, b: Point, scene: Scene, scope: SceneNode | undefined, add: boolean): void {
    const rect = between(a, b);
    if (!this.rect) this.rect = appendNew(this.overlays, 'rect', { class: 'sf-marquee' }) as SVGRectElement;
    for (const [name, value] of Object.entries(rect)) this.rect.setAttribute(name, String(value));
    const enclosed = nodesIntersecting(scene, rect, scope);
    this.selection.previewSelection(add ? [...this.selection.get(), ...enclosed] : enclosed);
  }

  /** The band released from `a` to `b`: select what it touches. */
  select(a: Point, b: Point, scene: Scene, scope: SceneNode | undefined, add: boolean): void {
    this.selection.select(nodesIntersecting(scene, between(a, b), scope), add);
  }

  clear(): void {
    remove(this.rect);
    this.rect = undefined;
    this.selection.clearPreview();
  }
}
