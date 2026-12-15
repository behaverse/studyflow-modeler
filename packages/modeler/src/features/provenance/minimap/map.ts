import { Canvas, type Bounds, type ElementRecord, type Study } from '@canvas/index.ts';
import type { Editor } from '@modeler/app/editor/port';
import { MAP_CSS } from '@modeler/features/provenance/minimap/styles';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** The card takes the diagram's own shape between these sizes, in CSS pixels, with `PAD` round the drawing. */
const MAX = { width: 280, height: 150 };
const MIN = { width: 120, height: 60 };
const PAD = 12;
/** How far a ring stands off what it rings, and how small it may be, in CSS pixels. */
const RING_GAP = 3;
const RING_MIN = 10;
/** What the map's own canvas would act on. */
const GESTURES = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'wheel', 'dblclick'] as const;
/** A host takes one shadow root for good, so a remount reuses it. */
const shadowRoots = new WeakMap<HTMLElement, ShadowRoot>();

/** The element the main diagram draws for `id`: itself, or the outermost collapsed container it lies in. */
export function onMainPlane(study: Study, id: string): ElementRecord | undefined {
  let element = study.get(id);
  while (element?.plane) element = study.get(element.plane);
  return element;
}

function around(points: readonly { x: number; y: number }[]): Bounds | undefined {
  if (points.length === 0) return undefined;
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

const boxOf = ({ bounds, waypoints }: ElementRecord): Bounds | undefined => bounds ?? around(waypoints ?? []);

/** The region of the main diagram the map shows, and the host's size for it: the diagram's shape, within limits. */
function placeOn(host: HTMLElement, study: Study): Bounds {
  const corners = study.list().filter((element) => !element.plane && element.kind !== 'label')
    .flatMap((element) => boxOf(element) ?? []).flatMap((b) => [b, { x: b.x + b.width, y: b.y + b.height }]);
  const extent = around(corners) ?? { x: 0, y: 0, width: 100, height: 100 };
  const scale = Math.min((MAX.width - 2 * PAD) / Math.max(extent.width, 1), (MAX.height - 2 * PAD) / Math.max(extent.height, 1), 1);
  const width = Math.max(MIN.width, extent.width * scale + 2 * PAD);
  const height = Math.max(MIN.height, extent.height * scale + 2 * PAD);
  host.style.width = `${width}px`;
  host.style.height = `${height}px`;
  return {
    x: extent.x + (extent.width - width / scale) / 2,
    y: extent.y + (extent.height - height / scale) / 2,
    width: width / scale,
    height: height / scale,
  };
}

export type MapView = {
  /** Rings the elements `focus` names and fades those `reached` lacks, all on the main diagram. */
  show(focus: readonly string[], reached: ReadonlySet<string>): void;
  destroy(): void;
};

/** A press or drag on the map moves the canvas there, onto the main diagram, and `onLook` hears it. */
export function drawMap(host: HTMLElement, { study, canvas }: Editor, onLook: () => void): MapView {
  const doc = host.ownerDocument;
  const shadow = shadowRoots.get(host) ?? host.attachShadow({ mode: 'closed' });
  shadowRoots.set(host, shadow);
  const style = doc.createElement('style');
  style.textContent = MAP_CSS;
  const view = doc.createElement('div');
  shadow.replaceChildren(style, view);
  // Sized first: a canvas that fits while its container has no size fits again when it gets one, over this map's view.
  let region = placeOn(host, study);
  const map = new Canvas(view, study, { editable: false, iconResolver: () => null });

  let focus: readonly string[] = [];
  let reached: ReadonlySet<string> = new Set();
  let seen = canvas.viewbox.shown;
  /** Whether the canvas shows the main diagram: not drilled into a collapsed sub-process, whose plane is its own. */
  const onMain = (): boolean => canvas.scope === undefined || !study.list().some((element) => element.plane === canvas.scope);
  let main = onMain();

  const frame = (name: string, { x, y, width, height }: Bounds): SVGRectElement => {
    const rect = doc.createElementNS(SVG_NS, 'rect');
    for (const [key, value] of Object.entries({ class: name, x, y, width, height })) rect.setAttribute(key, String(value));
    return rect;
  };
  const point = (): void => {
    const unit = region.width / Math.max(host.clientWidth, 1);
    const rings = focus.flatMap((id) => {
      const element = study.get(id);
      const box = element && boxOf(element);
      if (!box) return [];
      const [width, height] = [box.width, box.height].map((side) => Math.max(side + 2 * RING_GAP * unit, RING_MIN * unit));
      return [frame('focus', { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height })];
    });
    // Kept inside the card, so all four of its edges show even when the canvas shows more than the map does.
    const [left, top] = [Math.max(seen.x, region.x + unit), Math.max(seen.y, region.y + unit)];
    const right = Math.min(seen.x + seen.width, region.x + region.width - unit);
    const bottom = Math.min(seen.y + seen.height, region.y + region.height - unit);
    const inView = main && right > left && bottom > top;
    map.layer('minimap').replaceChildren(...(inView ? [frame('seen', { x: left, y: top, width: right - left, height: bottom - top })] : []), ...rings);
  };
  const fade = (): void => {
    for (const { id } of study.list()) map.mark(id, 'dimmed', !reached.has(id));
  };
  const fit = (): void => {
    region = placeOn(host, study);
    map.setViewbox(region);
    main = onMain();
    fade();
    point();
  };
  fit();

  const look = (event: PointerEvent): void => {
    const rect = host.getBoundingClientRect();
    const x = region.x + ((event.clientX - rect.left) / rect.width) * region.width;
    const y = region.y + ((event.clientY - rect.top) / rect.height) * region.height;
    onLook();
    // At the zoom the canvas had, which leaving a sub-process would otherwise reset to show all.
    const { width, height } = canvas.viewbox.shown;
    if (!main) canvas.setScope(undefined);
    const box = { x: x - width / 2, y: y - height / 2, width, height };
    if (event.type === 'pointerdown') void canvas.glideTo(box);
    else canvas.setViewbox(box);
  };
  // Caught in the capture phase, before the map's own canvas would select, pan or zoom.
  const gesture = (event: Event): void => {
    event.stopPropagation();
    if (event.type === 'wheel' || event.type === 'pointerdown') event.preventDefault();
    const press = event as PointerEvent;
    if (event.type === 'pointerdown') host.setPointerCapture(press.pointerId);
    if (event.type === 'pointerdown' || (event.type === 'pointermove' && press.buttons & 1)) look(press);
  };
  for (const type of GESTURES) host.addEventListener(type, gesture, { capture: true, passive: false });
  const stops = [
    study.on('change', fit),
    canvas.on('camera', (box) => { seen = box.shown; point(); }),
    canvas.on('scope', () => { main = onMain(); seen = canvas.viewbox.shown; point(); }),
  ];

  return {
    show(ids, lit) {
      focus = ids;
      reached = lit;
      fade();
      point();
    },
    destroy() {
      for (const type of GESTURES) host.removeEventListener(type, gesture, { capture: true });
      for (const stop of stops) stop();
      map.destroy();
      shadow.replaceChildren();
    },
  };
}
