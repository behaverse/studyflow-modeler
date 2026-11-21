import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { useRevision } from '@modeler/editor/hooks';
import { control } from '@modeler/composer/styles';
import { ICONS } from '@modeler/icons';
import { Minimap } from '@modeler/minimap/Minimap';
import {
  applyStatuses,
  assignLanes,
  collectProvenance,
  displayOrder,
  laneOf,
  type ProvenanceRecord,
  recordDetails,
  shortWhen,
} from '@modeler/provenance/records';
import { elementsOf, useReplayHighlights } from '@modeler/provenance/replay';
import { divider } from '@modeler/ui/styles';

const SPEEDS = [
  { label: '½×', ms: 1600 },
  { label: '1×', ms: 800 },
  { label: '2×', ms: 400 },
];

type Props = { onClose: () => void };

const scopeName = (r: ProvenanceRecord) =>
  (r.isDocument ? (r.action === 'executed' ? r.scopeId : 'document') : r.scopeId);

/**
 * The replay as the composer's face: the transport that walks the run trail, what the step at the playhead did, and
 * the track to scrub it, with the minimap over the composer's right end. The composer gives it its place and tint.
 */
export function ReplayFace({ onClose }: Props) {
  const editor = useModeler();
  // Another document on the canvas (a load, an undo, a redo) is another timeline: counted apart from the edits, which
  // the timeline below reads again on.
  const [docVersion, bumpDocVersion] = useReducer((n: number) => n + 1, 0);
  useEffect(() => editor.study.on('change', ({ cause }) => { if (cause !== 'edit') bumpDocVersion(); }), [editor]);
  return <ReplayTimeline key={docVersion} onClose={onClose} />;
}

function ReplayTimeline({ onClose }: Props) {
  const editor = useModeler();
  const revision = useRevision(editor);

  const records = useMemo(
    () => collectProvenance(editor.study.model),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `revision` stands in for the document
    [editor, revision],
  );
  const total = records.length;

  const trail = useMemo(() => {
    const clones = applyStatuses(records.map((r) => ({ ...r })));
    const graph = assignLanes(displayOrder([...clones]));
    return clones.map((r) => ({ record: r, lane: graph.get(r)?.lane ?? 0 }));
  }, [records]);

  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speedIdx, setSpeedIdx] = useState(1);
  const at = Math.min(cursor, total);
  useEffect(() => {
    if (!playing) return undefined;
    const id = setTimeout(() => {
      if (at >= total) setPlaying(false);
      else setCursor(at + 1);
    }, SPEEDS[speedIdx].ms);
    return () => clearTimeout(id);
  }, [playing, at, total, speedIdx]);

  // Clones per step: `applyStatuses` re-derives the as-of-this-moment flags without touching the originals.
  const shown = applyStatuses(records.slice(0, at).map((r) => ({ ...r })));
  const current = shown[shown.length - 1];
  useReplayHighlights(editor, shown);
  const focus = current ? elementsOf(current, editor.study).map((element) => element.id) : [];

  const jump = (to: number) => {
    setPlaying(false);
    setCursor(Math.min(Math.max(to, 0), total));
  };
  const step = (delta: number) => jump(at + delta);
  const togglePlay = () => {
    if (playing) { setPlaying(false); return; }
    if (at >= total) setCursor(0);
    setPlaying(true);
  };

  // Scrubbing: a press or drag anywhere on the track lands the playhead on the nearest step.
  const trackRef = useRef<HTMLDivElement>(null);
  const scrub = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (rect) jump(Math.round(((clientX - rect.left) / rect.width) * total));
  };

  // The usual keys of an animation tool: space plays, arrows step, Home/End jump to the ends. One listener lives
  // from mount to unmount and reads this render's handlers from a ref.
  const keys = useRef<Record<string, () => void>>({});
  useEffect(() => {
    keys.current = {
      ' ': togglePlay,
      ArrowLeft: () => step(-1),
      ArrowRight: () => step(1),
      Home: () => jump(0),
      End: () => jump(total),
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]')) return;
      const act = keys.current[e.key];
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Each document-level `executed` stamp is one run of the study, matching the Provenance dialog.
  const runs = shown.filter((r) => r.isDocument && r.action === 'executed').length;
  const btn = control.quietIcon;
  const frac = (n: number) => `${(n / Math.max(total, 1)) * 100}%`;

  return (
    <div className="relative flex flex-col w-full min-w-0 text-stone-900" data-testid="provenance-replay">
      {/* Over the composer's right end, toward the inspector's place: the whole study, with the step's element ringed. */}
      <Minimap focus={focus} className="absolute bottom-full right-0 mb-2" covers="right" />
      <div>
        <div className="flex items-center gap-1 h-10 pl-1">
          <span
            className={`${control.label} ${control.mode.replay} pr-2`}
            title="Plays the run back on the canvas"
          >
            <i className={ICONS.replay} aria-hidden="true" />
            Replay
          </span>
          {total === 0 ? (
            <p className="flex-1 text-sm text-stone-500 italic">No provenance yet.</p>
          ) : (
            <>
              <button type="button" onClick={() => jump(0)} disabled={at <= 0} className={btn} title="Start" aria-label="Jump to start">
                <i className={ICONS.jumpToStart} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => step(-1)} disabled={at <= 0} className={btn} title="Back" aria-label="Step back">
                <i className={ICONS.chevronLeft} aria-hidden="true" />
              </button>
              <button type="button" onClick={togglePlay} className={control.primaryIcon} title={playing ? 'Pause (space)' : 'Play the timeline (space)'} aria-label={playing ? 'Pause' : 'Play'}>
                <i className={playing ? ICONS.pause : ICONS.play} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => step(1)} disabled={at >= total} className={btn} title="Forward" aria-label="Step forward">
                <i className={ICONS.chevronRight} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => jump(total)} disabled={at >= total} className={btn} title="End" aria-label="Jump to end">
                <i className={ICONS.jumpToEnd} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)}
                className={`${control.quiet} font-mono`}
                title="Speed"
                aria-label={`Speed ${SPEEDS[speedIdx].label}`}
              >
                {SPEEDS[speedIdx].label}
              </button>
              <span className={`${divider.vertical} mx-1.5`} aria-hidden="true" />
              {current ? (
                // What the step at the playhead did, to what, and when; who, with what and the rest show on hover, and in
                // the Provenance view, whose rows the replay walks.
                <div
                  className="flex items-center gap-2 flex-1 min-w-0 overflow-hidden whitespace-nowrap"
                  title={[...recordDetails(current).map(([label, value]) => `${label}: ${value}`), current.note ?? ''].filter(Boolean).join('\n')}
                >
                  {current.icon && <i className={`${current.icon} size-3.5 shrink-0 text-stone-500`} aria-hidden="true" />}
                  <span className={`text-sm font-semibold shrink-0 ${current.action === 'invalidated' ? 'text-red-600' : 'text-stone-900'}`}>{current.action}</span>
                  <span className="text-xs font-mono text-stone-600 truncate min-w-0">{scopeName(current)}</span>
                  <span className="text-xs font-mono text-stone-500 shrink-0" title={current.when}>{shortWhen(current.when) ?? '—'}</span>
                </div>
              ) : (
                <p className="flex-1 text-xs text-stone-500 italic">Before the first record.</p>
              )}
              {runs > 0 && (
                <span className="text-[0.6875rem] text-stone-500 whitespace-nowrap shrink-0">
                  <strong className="text-stone-500">{runs}</strong> {runs === 1 ? 'run' : 'runs'}
                </span>
              )}
              <span className="text-[0.6875rem] font-mono text-stone-500 whitespace-nowrap shrink-0 pl-1">{at}/{total}</span>
            </>
          )}
          <button type="button" onClick={onClose} className={control.secondary} title="Stop the replay and bring the inspector back" aria-label="Close replay">
            Close
          </button>
        </div>
        {total > 0 && (
          <div
            ref={trackRef}
            className="relative h-7 mx-2 mb-1.5 cursor-ew-resize touch-none select-none"
            role="slider"
            tabIndex={0}
            aria-label="Replay position"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={at}
            aria-valuetext={current ? `${at} of ${total}: ${current.action} ${scopeName(current)}` : `0 of ${total}`}
            title="Scrub through the timeline as of any moment"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); scrub(e.clientX); }}
            onPointerMove={(e) => { if (e.buttons & 1) scrub(e.clientX); }}
          >
            <div className="absolute inset-x-0 top-1/2 h-px bg-black/10" aria-hidden="true" />
            <div className="absolute top-1/2 h-[0.1875rem] -translate-y-1/2 rounded-full bg-stone-400/40" style={{ left: 0, width: frac(at) }} aria-hidden="true" />
            {trail.map(({ record: r, lane }, i) => {
              // Run stamps read as tall section marks, invalidation markers as red, the rest by lane.
              const stamp = r.isDocument && r.action === 'executed';
              const color = r.action === 'invalidated' ? '#ef4444' : laneOf(lane).hex;
              return (
                <span
                  key={i}
                  className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity ${stamp ? 'w-[0.3125rem] h-5' : 'w-[0.1875rem] h-2.5'} ${i < at ? '' : 'opacity-25'}`}
                  style={{ left: frac(i + 1), backgroundColor: color }}
                  title={`${i + 1}/${total} · ${r.action} ${scopeName(r)} — ${shortWhen(r.when) ?? '—'}`}
                />
              );
            })}
            {/* No `left` transition */}
            <div
              className="absolute top-0 bottom-0 -translate-x-1/2 pointer-events-none"
              style={{ left: frac(at) }}
              aria-hidden="true"
            >
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[0.125rem] rounded-full bg-stone-900" />
              <div className="absolute top-0 left-1/2 -translate-x-1/2 size-2 rounded-[0.125rem] rotate-45 bg-stone-900" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
