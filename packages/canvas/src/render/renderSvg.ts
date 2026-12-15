import { isPastedImage } from '@core/model/pastedImages.ts';

import { ensureArrowMarkers } from '@canvas/render/edges.ts';
import { Renderer, type RendererOptions } from '@canvas/render/renderer.ts';
import { appendNew, attr, create } from '@canvas/render/svg.ts';
import type { SceneElement, SceneNode } from '@canvas/study/scene.ts';
import { studyInternals, type Study } from '@canvas/study/Study.ts';
import { boundsOf, isHidden } from '@canvas/study/tree.ts';

export interface RenderSvgOptions extends RendererOptions {
  /** Draw what a view drilled into this container shows; without it, the whole diagram. */
  scope?: string;
  /** Where to mint the picture: the page's document, or jsdom's outside a browser. */
  document: Document;
  /** Draw pasted images, as a `.studyflow.png` does; otherwise they and their links are left out. */
  pastedImages?: boolean;
}

/** Room round the drawing, so a stroke on its edge is not cut. */
const MARGIN = 4;

/** What a view of `study` shows, as standalone SVG text framed on it, with none of the editor's chrome. */
export function renderSvg(study: Study, { scope, document, pastedImages = false, ...options }: RenderSvgOptions): string {
  const container = scope === undefined ? undefined : studyInternals(study).scene.elementsById.get(scope);
  return picture(study, document, container?.kind === 'node' ? container : undefined, pastedImages, options);
}

function ofPastedImage(element: SceneElement): boolean {
  if (element.kind === 'edge') return isPastedImage(element.source?.element) || isPastedImage(element.target?.element);
  return element.kind === 'node' && isPastedImage(element.element);
}

function picture(study: Study, doc: Document, scope: SceneNode | undefined, pastedImages: boolean, options: RendererOptions): string {
  const { scene } = studyInternals(study);
  const shows = (element: SceneElement): boolean => !isHidden(element, scope) && (pastedImages || !ofPastedImage(element));
  const svg = create(doc, 'svg', { xmlns: 'http://www.w3.org/2000/svg', class: 'sf-canvas' });
  ensureArrowMarkers(appendNew(svg, 'defs'));
  const renderer = new Renderer(doc, options);
  renderer.scope = scope;
  renderer.renderScene(scene, appendNew(svg, 'g', { 'data-layer': 'elements' }), shows);
  const box = boundsOf([...scene.elementsById.values()].filter(shows));
  if (box) {
    const width = box.width + MARGIN * 2;
    const height = box.height + MARGIN * 2;
    attr(svg, { viewBox: `${box.x - MARGIN} ${box.y - MARGIN} ${width} ${height}`, width, height });
  }
  const view = doc.defaultView;
  return view ? new view.XMLSerializer().serializeToString(svg) : svg.outerHTML;
}
