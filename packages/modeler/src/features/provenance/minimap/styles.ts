import { material } from '@modeler/app/ui/styles';

export const minimap = {
  root: `hidden md:block overflow-hidden cursor-pointer touch-none ${material.panel}`,
} as const;

/** Its own, since neither the page's stylesheet nor the canvas's reaches into the shadow root. */
export const MAP_CSS = `
div { width: 100%; height: 100%; }
svg * { vector-effect: non-scaling-stroke; stroke-width: 1px; marker-start: none; marker-end: none; }
text { display: none; }
.sf-mark-dimmed { opacity: 0.25; }
.focus { fill: var(--color-replay-ink); fill-opacity: 0.15; stroke: var(--color-replay-ink); stroke-width: 2px; }
.seen { fill: var(--color-replay-ink); fill-opacity: 0.06; stroke: var(--color-replay-ink); stroke-opacity: 0.5; }
`;
