
import { Canvas, renderSvg } from '@canvas/index.ts';
import type { CanvasOptions, Insets, Study } from '@canvas/index.ts';
import { FileLink, type LinkStore } from '@modeler/app/diagram/link';
import { resolveIcon } from '@modeler/app/draw/icons';
import TokenSimulator from '@modeler/app/simulation/TokenSimulator';
import { getSettings, subscribeSettings } from '@modeler/app/settings/store';
import type { Editor } from '@modeler/app/editor/port';
import { ReviewState } from '@modeler/app/review/store';

export type MountEditorOptions = {
  container: HTMLElement;
  study: Study;
  linkStore: LinkStore;
};

/** Between the diagram and the chrome, in CSS pixels. */
const CHROME_GAP = 8;

/** Measured on each call from every element marked `data-covers="<edge>"` that shows. */
function coveredEdges(container: HTMLElement): Insets {
  const view = container.getBoundingClientRect();
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  for (const element of container.ownerDocument.querySelectorAll<HTMLElement>('[data-covers]')) {
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    const reach = { top: box.bottom - view.top, right: view.right - box.left, bottom: view.bottom - box.top, left: box.right - view.left };
    const edge = element.dataset.covers as keyof typeof reach;
    if (edge in reach) insets[edge] = Math.max(insets[edge], reach[edge] + CHROME_GAP);
  }
  return insets;
}

export function mountEditor(options: MountEditorOptions): Editor {
  const { study } = options;
  const drawing: CanvasOptions = { iconResolver: (key, element) => resolveIcon(study.model.metamodel.catalog, key, element) };
  const canvas = new Canvas(options.container, study, { ...drawing, insets: () => coveredEdges(options.container) });

  const link = new FileLink(study, options.linkStore);

  const simulation = new TokenSimulator({ study, canvas });

  const applySettings = (): void => canvas.setSnapToGrid(getSettings().snapToGrid);
  applySettings();
  const unsubscribeSettings = subscribeSettings(applySettings);

  return {
    toSvg: (svg) => renderSvg(study, { ...drawing, document: options.container.ownerDocument, scope: canvas.scope, ...svg }),
    study,
    canvas,
    link,
    review: new ReviewState(),
    simulation,
    destroy: () => {
      simulation.dispose();
      link.dispose();
      unsubscribeSettings();
      canvas.destroy();
    },
  };
}
