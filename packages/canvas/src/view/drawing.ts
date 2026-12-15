/** Keeps the elements layer in step with the scene, by id. */

import type { Renderer } from '@canvas/render/renderer.ts';
import { translation } from '@canvas/render/svg.ts';
import type { Selection } from '@canvas/interaction/selection.ts';
import { labelIdOf } from '@canvas/study/labels.ts';
import type { Point, Scene, SceneElement } from '@canvas/study/scene.ts';
import { zRankOf } from '@canvas/study/tree.ts';
import type { Layers } from '@canvas/view/layers.ts';
import { follow, leave, slide } from '@canvas/view/motion.ts';

/** How far, in diagram units, an edit must carry a shape before the view shows it travelling: a nudge just lands. */
const MOVE_TO_SHOW = 16;

/** Let go of an erased element's group: no longer the element's, it fades where it was. */
function fadeOut(g: SVGGElement): void {
  g.removeAttribute('data-element-id');
  leave(g);
}

export class Drawing {
  private readonly renderer: Renderer;
  private readonly layers: Layers;
  private readonly selection: Selection;
  private readonly scene: () => Scene;

  constructor(renderer: Renderer, layers: Layers, selection: Selection, scene: () => Scene) {
    this.renderer = renderer;
    this.layers = layers;
    this.selection = selection;
    this.scene = scene;
  }

  /** Shapes and captions only. */
  places(ids: readonly string[]): Map<string, Point> {
    const places = new Map<string, Point>();
    for (const id of ids) {
      const g = this.renderer.graphicsById.get(id);
      if (g && !g.classList.contains('sf-connection')) places.set(id, translation(g));
    }
    return places;
  }

  /** Shapes an edit carried far (a layout, a spread) travel from `before`; the connections they pull appear once they arrive. */
  showMoves(before: ReadonlyMap<string, Point>, changed: readonly SceneElement[]): void {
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

  /** Fading, and dropped from the markers and the selection. */
  erase(removed: readonly string[]): void {
    const gone = new Set(removed);
    for (const id of removed) {
      this.renderer.erase(id, fadeOut);
      this.renderer.erase(labelIdOf({ id }), fadeOut);
      this.selection.forget(id);
    }
    const selected = this.selection.get();
    const keep = selected.filter((element) => !gone.has(element.kind === 'label' ? element.owner.id : element.id));
    if (keep.length < selected.length) this.selection.select(keep.length > 0 ? keep : null);
  }

  /** Back to paint order (`zRankOf`) after a move into or out of a container, implied links included. */
  restack(): void {
    const scene = this.scene();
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

  /** With their captions, and the implied links, which may run to any of them. */
  redraw(elements: readonly SceneElement[]): void {
    const seen = new Set<string>();
    for (const element of elements) {
      if (seen.has(element.id)) continue;
      seen.add(element.id);
      if (element.kind === 'label') {
        if (!element.owner.label) continue;
        this.renderer.redraw(element);
        this.selection.restoreMarkers(element.id);
        continue;
      }
      const label = element.label;
      if (!this.renderer.redraw(element)) continue;
      this.selection.restoreMarkers(element.id);
      if (!label) {
        const labelId = labelIdOf(element);
        if (this.renderer.erase(labelId)) {
          this.selection.forget(labelId);
          if (this.selection.isSelected(labelId)) this.selection.select(this.selection.get().filter((e) => e.id !== labelId));
        }
      } else {
        if (this.renderer.graphicsById.has(label.id)) this.renderer.redraw(label);
        else this.mount(label);
        this.selection.restoreMarkers(label.id);
      }
    }
    this.renderer.refreshJumps(elements);
    this.renderer.drawImplied(this.layers.getLayer('elements'));
    this.selection.refresh();
  }

  /** At its z-rank, with what the selection already marks on it. */
  mount(element: SceneElement): SVGGElement {
    const g = this.renderer.draw(element);
    const layer = this.layers.getLayer('elements');
    const owner = element.kind === 'label' ? this.renderer.graphicsById.get(element.owner.id) : undefined;
    if (owner?.parentNode === layer) layer.insertBefore(g, owner.nextSibling);
    else layer.insertBefore(g, this.firstAbove(layer, element));
    this.renderer.graphicsById.set(element.id, g);
    this.selection.restoreMarkers(element.id);
    if (element.kind === 'edge') this.renderer.refreshJumps([element]);
    if (element.kind !== 'label' && element.label) this.mount(element.label);
    return g;
  }

  private firstAbove(layer: SVGGElement, element: SceneElement): ChildNode | null {
    const scene = this.scene();
    const rank = zRankOf(element);
    for (const child of Array.from(layer.childNodes)) {
      const id = (child as Element).getAttribute?.('data-element-id');
      const other = id ? scene.elementsById.get(id) : undefined;
      if (other && zRankOf(other) > rank) return child;
    }
    return null;
  }
}
