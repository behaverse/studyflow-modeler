import { useEffect, useRef, type RefObject } from 'react';
import { assignLanes, displayOrder, laneOf, type ProvenanceRecord } from '@modeler/features/provenance/records';
import { computeSegLengths, dedupePoints, samplePolyline, smootherstep, tokenAnchor } from '@modeler/app/simulation/polyline';
import type { ElementRecord, Point, Study } from '@canvas/index.ts';
import type { Canvas, Editor } from '@modeler/app/editor/port';

/** The elements the study holds for this record: its own scope, or the flow its `what` mentions. */
export function elementsOf(record: ProvenanceRecord, study: Study): ElementRecord[] {
  const scope = record.isDocument ? undefined : study.get(record.scopeId);
  // `what` is a flow id on gateway decisions, a timestamp elsewhere; only the former resolves.
  const mentioned = record.what ? study.get(record.what) : undefined;
  return [scope, mentioned].filter((element): element is ElementRecord => element !== undefined);
}

/** Everything the records touched: the elements they name with their captions, and the flows between two of those. */
export function touchedBy(records: readonly ProvenanceRecord[], study: Study): ReadonlySet<string> {
  const touched = new Set(records.flatMap((record) => elementsOf(record, study).map((element) => element.id)));
  for (const { id, source, target } of study.list({ kind: 'edge' })) {
    if (source && target && touched.has(source) && touched.has(target)) touched.add(id);
  }
  for (const { id, owner } of study.list({ kind: 'label' })) if (owner && touched.has(owner)) touched.add(id);
  return touched;
}

/** Faded during a plane change: the canvas's container, which the app owns. */
function viewOf(canvas: Canvas): HTMLElement {
  return canvas.getContainer();
}

function resetFade(canvas: Canvas): void {
  const view = viewOf(canvas);
  view.style.transition = '';
  view.style.transform = '';
  view.style.opacity = '';
}

/** Stops the token's glide and any plane change in progress, whose fade snaps back. */
function stopMotion(canvas: Canvas, glideFrame: RefObject<number | null>, planeShift: RefObject<number | null>): void {
  if (glideFrame.current) cancelAnimationFrame(glideFrame.current);
  glideFrame.current = null;
  if (!planeShift.current) return;
  clearTimeout(planeShift.current);
  planeShift.current = null;
  resetFade(canvas);
}

/** Dim the canvas, light up elements as their records land, and float a token on the active one. */
export function useReplayHighlights(editor: Editor, shown: ProvenanceRecord[], touched: ReadonlySet<string>): void {
  const marked = useRef<Array<[string, string]>>([]);
  const tokenRef = useRef<any>(null);
  const tokenPos = useRef<{ x: number; y: number; elId: string; rootId?: string } | null>(null);
  const glideFrame = useRef<number | null>(null);
  const planeShift = useRef<number | null>(null);

  useEffect(() => {
    const { canvas } = editor;
    return () => {
      for (const [id, m] of marked.current) canvas.mark(id, m, false);
      marked.current = [];
      stopMotion(canvas, glideFrame, planeShift);
      resetFade(canvas);
      tokenPos.current = null;
      tokenRef.current?.remove();
      tokenRef.current = null;
    };
  }, [editor]);

  useEffect(() => {
    const { canvas, study } = editor;

    const flows = study.list({ kind: 'edge' });
    const newest = new Map<string, ProvenanceRecord>();
    for (const r of shown) if (!r.isDocument && r.action === 'executed') newest.set(r.scopeId, r);

    for (const [id, m] of marked.current) canvas.mark(id, m, false);
    marked.current = [];
    const add = (id: string, m: string) => {
      canvas.mark(id, m);
      marked.current.push([id, m]);
    };
    for (const element of study.list()) if (!touched.has(element.id)) add(element.id, 'dimmed');
    for (const [id, r] of newest) if (r.invalidated) add(id, 'error');

    const current = shown[shown.length - 1];
    const target = current ? elementsOf(current, study).find((el) => el.bounds) : undefined;
    const layer = canvas.layer('provenance-replay', 1000);
    if (!tokenRef.current) {
      tokenRef.current = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      tokenRef.current.setAttribute('r', '8');
      tokenRef.current.setAttribute('class', 'studyflow-replay-token');
    }
    const token = tokenRef.current;
    if (token.parentNode !== layer) layer.appendChild(token);
    // The token wears its branch's colour; a run stamp that opens a branch switches it.
    const lane = current ? assignLanes(displayOrder([...shown])).get(current)?.lane ?? 0 : 0;
    token.style.fill = laneOf(lane).hex;

    const setPos = (p: Point, elId: string, rootId?: string) => {
      token.setAttribute('cx', String(p.x));
      token.setAttribute('cy', String(p.y));
      tokenPos.current = { x: p.x, y: p.y, elId, rootId };
    };
    // An interrupted plane dive snaps visible; its pending placement is superseded by this step.
    stopMotion(canvas, glideFrame, planeShift);

    if (!target) {
      // A document record moves nothing: the token idles, dimmed, where the last step left it.
      if (tokenPos.current) token.style.opacity = '0.35';
      else token.style.display = 'none';
      return;
    }
    token.style.display = '';
    token.style.opacity = '';
    const to = tokenAnchor(target);
    // The plane that draws the target: a collapsed container's, by id, or the root's (`undefined`).
    const plane = target.plane;
    const rootId = plane ?? study.root.id;
    const from = tokenPos.current;

    // Centres a point, keeping the user's own zoom while it is readable.
    const camera = (center: Point) => {
      const vb = canvas.viewbox;
      const scale = Math.min(1.3, Math.max(0.6, vb.scale));
      const width = vb.outer.width / scale;
      const height = vb.outer.height / scale;
      return { x: center.x - width / 2, y: center.y - height / 2, width, height };
    };

    // A glide stays within one plane: the first step lands directly, and a plane change, or a target the drill-down
    // hides, dives instead.
    if (!from || from.rootId !== rootId || !canvas.draws(target.id)) {
      const place = () => {
        canvas.setScope(plane);
        setPos(to, target.id, rootId);
        canvas.reveal(target.id);
        canvas.setViewbox(camera(to));
      };
      const view = viewOf(canvas);
      if (!from) {
        place();
        return;
      }
      // The doorway the camera flies through: the collapsed shape entered, or the one the old plane belongs to.
      const oldScope = canvas.scope;
      const doorIn = plane === undefined ? undefined : study.get(plane);
      const doorOut = oldScope === undefined ? undefined : study.get(oldScope);
      const inward = doorIn && doorIn.plane === oldScope ? doorIn.bounds : undefined;
      const outward = !inward && doorOut && doorOut.plane === plane ? doorOut.bounds : undefined;
      const doorway = (shape: any) => {
        const vb = canvas.viewbox;
        const scale = Math.min(3, vb.outer.width / (shape.width * 1.5), vb.outer.height / (shape.height * 1.5));
        const width = vb.outer.width / scale;
        const height = vb.outer.height / scale;
        return { x: shape.x + shape.width / 2 - width / 2, y: shape.y + shape.height / 2 - height / 2, width, height };
      };
      // A step that arrives mid-glide stops it, and `then` does not run.
      const fly = (dest: any, ms: number, fade: 'out' | 'in', then?: () => void) => {
        void view.getBoundingClientRect();
        view.style.transition = `opacity ${ms}ms ease-in-out`;
        view.style.opacity = fade === 'out' ? '0' : '1';
        void canvas.glideTo(dest, ms).then((arrived) => { if (arrived) then?.(); });
      };

      if (inward) {
        // Fly into the collapsed shape, fading out, then surface inside its plane.
        fly(doorway(inward), 420, 'out', () => {
          place();
          view.style.transition = 'none';
          view.style.transform = 'scale(0.92)';
          view.style.transformOrigin = '50% 50%';
          // A forced reflow commits the pose for the settle: `requestAnimationFrame` starves in hidden tabs, freezing
          // the dive.
          void view.getBoundingClientRect();
          view.style.transition = 'opacity 300ms ease-out, transform 300ms ease-out';
          view.style.opacity = '1';
          view.style.transform = 'scale(1)';
          planeShift.current = window.setTimeout(() => {
            resetFade(canvas);
            planeShift.current = null;
          }, 320);
        });
        return;
      }
      if (outward) {
        // Quick fade, then pull back out of the shape the plane belonged to.
        view.style.transition = 'opacity 160ms ease-in';
        view.style.opacity = '0';
        planeShift.current = window.setTimeout(() => {
          planeShift.current = null;
          canvas.setScope(plane);
          setPos(to, target.id, rootId);
          const dest = camera(to);
          canvas.setViewbox(doorway(outward));
          view.style.transition = 'none';
          fly(dest, 420, 'in', () => resetFade(canvas));
        }, 170);
        return;
      }
      // No doorway to fly through (a sibling plane, say): a plain crossfade.
      view.style.transition = 'opacity 200ms ease-in';
      view.style.opacity = '0';
      planeShift.current = window.setTimeout(() => {
        place();
        view.style.transition = 'none';
        void view.getBoundingClientRect();
        view.style.transition = 'opacity 280ms ease-out';
        view.style.opacity = '1';
        planeShift.current = window.setTimeout(() => {
          resetFade(canvas);
          planeShift.current = null;
        }, 300);
      }, 210);
      return;
    }
    if (from.x === to.x && from.y === to.y) return;
    // Follow the sequence flow when one directly links the two steps, either way around.
    const flow = flows.find((edge) => (edge.source === from.elId && edge.target === target.id)
      || (edge.source === target.id && edge.target === from.elId));
    const waypoints: Point[] = (flow?.waypoints ?? []).map((wp) => ({ x: wp.x, y: wp.y }));
    if (flow?.source === target.id) waypoints.reverse();
    const points = dedupePoints([{ x: from.x, y: from.y }, ...waypoints, to]);
    const { segLengths, totalDist } = computeSegLengths(points);
    const duration = Math.min(450, Math.max(200, totalDist / 0.7));
    const start = performance.now();
    // Camera and token move over the same time.
    void canvas.glideTo(camera(to), duration);
    const frame = (now: number) => {
      const t = Math.min((now - start) / duration, 1);
      setPos(samplePolyline(points, segLengths, smootherstep(t) * totalDist), target.id, rootId);
      glideFrame.current = t < 1 ? requestAnimationFrame(frame) : null;
    };
    glideFrame.current = requestAnimationFrame(frame);
  }, [editor, shown, touched]);
}
