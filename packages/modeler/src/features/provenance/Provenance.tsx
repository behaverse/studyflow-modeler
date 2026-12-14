import { useMemo, useState } from 'react';
import { openReplay } from '@modeler/app/mode';
import { useModeler } from '@modeler/app/useModeler';
import { TOOL } from '@modeler/app/version';
import { executeCommand } from '@modeler/app/editor/bus';
import { elementLabel } from '@modeler/app/elementLabel';
import { getStoredUserEmail } from '@modeler/app/provenance/user';
import {
  assignLanes,
  collectProvenance,
  DETAIL_ICONS,
  displayOrder,
  laneOf,
  markOf,
  MARKS,
  type ProvenanceRecord,
  type RecordMark,
  recordDetails,
  scopeName,
  shortWhen,
} from '@modeler/features/provenance/records';
import { chip, dialog as d, idText } from '@modeler/app/ui/styles';
import { ICONS } from '@modeler/app/icons';
import { CommandButton } from '@modeler/app/commands/CommandButton';
import { useRevision, useSelection } from '@modeler/app/editor/hooks';
import { showElement } from '@modeler/app/views/hooks';
import { clearViewScope, closeView, useViews } from '@modeler/app/views/store';
import { view as v } from '@modeler/app/views/styles';
import { t } from '@modeler/app/i18n';

const LANE_W = 12;
const laneX = (lane: number) => lane * LANE_W + 4.5;
// The element-shape icons sit in their own left column, outside the tree, so they align.
const ICON_GUTTER = 22;

/**
 * A record's mark on its lane, 13 across. Its colour is the lane's (the class it is given), which says which branch;
 * its shape says what became of the record: a disc ran, a ring was kept from an earlier run, a cross was invalidated.
 * The paper under it keeps the lane's line from showing through.
 */
function Mark({ mark, className, style }: { mark: RecordMark; className: string; style?: React.CSSProperties }) {
  return (
    <svg viewBox="-6.5 -6.5 13 13" className={`size-[0.8125rem] ${className}`} style={style} data-mark={mark} aria-hidden="true">
      <circle r="6.5" className="fill-paper" />
      {mark === 'ran' && <circle r="4.5" fill="currentColor" />}
      {mark === 'kept' && <circle r="3.5" fill="none" stroke="currentColor" strokeWidth="2" />}
      {mark === 'invalidated' && <path d="M -3.25 -3.25 L 3.25 3.25 M 3.25 -3.25 L -3.25 3.25" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
    </svg>
  );
}

/**
 * The provenance, a tab of the views dialog: who changed the study and who ran it, oldest first, as the
 * modeler and the runner stamped it into the file. Invalidating a run record appends a marker, so the next run
 * re-executes that step and what depends on it; the replay plays the timeline on the canvas. The selection's records
 * are marked, a press on a record shows its element on the canvas, and `p` shows one element's records alone. A row
 * names its element as a person reads it; its id, the file's word for it, is the row's tooltip, and stands in the row
 * where the element has no name of its own. A record's mark is in its branch's colour, and the legend under the trail
 * says what its shape means.
 */
export function ProvenanceView() {
  const modeler = useModeler();
  const selection = useSelection(modeler);
  const { scope } = useViews();
  const revision = useRevision(modeler);

  const [showReused, setShowReused] = useState(true);
  const allRecords = useMemo(
    () => collectProvenance(modeler.study.model),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `revision` stands in for the document
    [modeler, revision],
  );
  const hasReused = allRecords.some((r) => r.action === 'reused');
  const visible = displayOrder(allRecords.filter((r) =>
    (!scope || r.scopeId === scope) && (showReused || r.action !== 'reused')));
  const graph = assignLanes(visible);
  const laneCount = visible.length ? (graph.get(visible[0])?.laneCount ?? 1) : 1;
  // Room for every lane plus a pending-branch stub curving right of the last one.
  const gutter = (laneCount + 1) * LANE_W;

  const { canUndo, canRedo } = modeler.study;
  // The one element whose records show alone, by its name.
  const scoped = scope ? modeler.study.get(scope) : undefined;
  const scopedName = scope ? elementLabel(scoped?.name, scoped?.extension ?? scoped?.type ?? scope) : '';

  const invalidate = async (r: ProvenanceRecord) => {
    await executeCommand(modeler, {
      type: 'InvalidateProvenanceRecord',
      elementId: r.scopeId,
      entry: r.entry,
      who: getStoredUserEmail(),
      with: TOOL,
    });
  };

  // A `run` names a run repository.
  const repos = new Set(visible.filter((r) => r.run).map((r) => r.run));
  const repoName = repos.size === 1 ? [...repos][0] : null;
  // The modeler never reads the repository; this is the command to run in a terminal.
  const repoRecipe = repoName ? `git -C runs/${repoName} log --graph --oneline --all` : null;
  const [copied, setCopied] = useState(false);
  const copyRecipe = async () => {
    if (!repoRecipe) return;
    await navigator.clipboard.writeText(repoRecipe);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <>
      <div className={v.bar}>
        {scope && (
          <span className={chip.base}>
            <i className={`${ICONS.filter} size-3 shrink-0`} aria-hidden="true" />
            <span className="truncate max-w-[16rem]" title={scope}>{scopedName}</span>
            <button type="button" onClick={clearViewScope} className={chip.clear} title={t('Show every record')} aria-label={t('Clear Provenance Filter')}>
              <i className={ICONS.close} aria-hidden="true" />
            </button>
          </span>
        )}
        {hasReused && (
          <label
            className="inline-flex items-center gap-1.5 cursor-pointer select-none"
            title={t('Show steps a run reused')}
          >
            <input
              type="checkbox"
              checked={showReused}
              onChange={(e) => setShowReused(e.target.checked)}
              className={d.checkbox}
            />
            {t('reused')}</label>
        )}
        {repoRecipe && (
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <code
              className={`text-[0.6875rem] font-mono text-ink-muted truncate max-w-[22rem]`}
              title={t("The run repository's history")}
            >
              {repoRecipe}
            </code>
            <button
              type="button"
              onClick={copyRecipe}
              className="text-ink-faint hover:text-ink-strong transition-colors cursor-pointer"
              title={t('Copy the git command')}
              aria-label={t('Copy the git history command')}
            >
              <i className={`${copied ? ICONS.check : ICONS.copy} size-3`} aria-hidden="true" />
            </button>
          </span>
        )}
        <span className="ml-auto flex items-center gap-0.5">
          <button type="button" onClick={() => { closeView(); openReplay(); }} className={`${v.action} mr-1`} title={t('Replay on the canvas')} aria-label={t('Replay on the canvas')} disabled={allRecords.length === 0}>
            {t('Replay')}</button>
          <button type="button" onClick={() => executeCommand(modeler, { type: 'Undo' })} disabled={!canUndo} className={d.headerButton} title={t('Undo')} aria-label={t('Undo')}>
            <i className={`${ICONS.undo} size-4 block`}></i>
          </button>
          <button type="button" onClick={() => executeCommand(modeler, { type: 'Redo' })} disabled={!canRedo} className={d.headerButton} title={t('Redo')} aria-label={t('Redo')}>
            <i className={`${ICONS.redo} size-4 block`}></i>
          </button>
        </span>
      </div>
            {visible.length === 0 ? (
              <div className={v.empty}>
                <p>{scope ? t('Nothing recorded for {scope} yet.', { scope: scopedName }) : t('No runs yet.')}</p>
                {/* Run, while that feature is on. */}
                {!scope && <CommandButton id="run" className={v.emptyAction}>{t('Run the Study')}</CommandButton>}
              </div>
            ) : (
              <ol className="relative overflow-x-clip" data-testid="provenance-log">
                {visible.map((r, idx) => {
                  const voided = !!r.invalidated;
                  // A consumed marker is inert history, a `reused` line is a skip; both grey and dimmed.
                  const red = voided || (r.action === 'invalidated' && !r.consumed);
                  const muted = !!r.consumed || r.action === 'reused';
                  const g = graph.get(r) ?? { lane: 0, laneCount: 1, lines: [] };
                  return (
                    <li
                      key={idx}
                      className={`relative py-1 cursor-pointer rounded-md ${!r.isDocument && selection.includes(r.scopeId) ? v.selected : ''}`}
                      style={{ paddingLeft: ICON_GUTTER + gutter + 8 }}
                      onClick={() => { if (!r.isDocument) showElement(modeler, r.scopeId); }}
                    >
                      {r.icon && (
                        <i
                          className={`${r.icon} size-3.5 absolute left-0 top-[0.5625rem] ${red ? 'text-danger-400' : 'text-ink-faint'} ${muted ? 'opacity-60' : ''}`}
                          aria-hidden="true"
                        />
                      )}
                      <svg className="absolute inset-y-0 h-full overflow-visible" style={{ left: ICON_GUTTER }} width={gutter} aria-hidden="true">
                        {g.lines.map((ln) => (
                          <line
                            key={ln.lane}
                            x1={laneX(ln.lane)}
                            y1={ln.fromDot ? 16 : ln.fromCurve ? 14 : 0}
                            x2={laneX(ln.lane)}
                            y2={ln.toDot ? 16 : '100%'}
                            className={laneOf(ln.lane).stroke}
                            strokeWidth="1.5"
                          />
                        ))}
                        {g.opens != null && (
                          <path
                            d={`M ${laneX(g.lane)} 21 C ${laneX(g.lane)} 34, ${laneX(g.opens)} 30, ${laneX(g.opens)} 46`}
                            className={`fill-none ${laneOf(g.opens).stroke}`}
                            strokeWidth="1.5"
                            strokeLinecap="round"
                          />
                        )}
                        {g.pendingBranch && (
                          <path
                            d={`M ${laneX(g.lane)} 21 C ${laneX(g.lane)} 31, ${laneX(g.lane) + 12} 28, ${laneX(g.lane) + 12} 42`}
                            className="fill-none stroke-danger-400/80"
                            strokeWidth="1.5"
                            strokeDasharray="3 2"
                            strokeLinecap="round"
                          />
                        )}
                      </svg>
                      <Mark
                        mark={markOf(r)}
                        className={`absolute top-[0.59375rem] ${laneOf(g.lane).ink} ${muted ? 'opacity-60' : ''}`}
                        style={{ left: ICON_GUTTER + g.lane * 12 - 2 }}
                      />
                      <div
                        className={`flex items-center gap-x-2.5 flex-nowrap min-w-0 rounded-md -mx-1.5 px-1.5 py-0.5 ${red ? 'bg-danger-500/[0.06]' : 'hover:bg-hovered'} ${muted ? 'opacity-60' : ''} transition-colors`}
                      >
                        <span
                          className={`text-sm font-semibold ${voided ? 'text-danger-700 line-through decoration-danger-400' : red ? 'text-danger-600' : 'text-ink-strong'}`}
                        >
                          {r.action}
                        </span>
                        <span
                          className={`text-xs truncate max-w-[12rem] shrink-0 ${red ? 'text-danger-700/80' : 'text-ink-muted'}`}
                          title={r.scopeId}
                        >
                          {scopeName(r)}
                        </span>
                        {!r.named && <code className={`${idText} shrink-0`}>{r.scopeId}</code>}
                        {g.pendingBranch && (
                          <span
                            className="inline-flex items-center gap-1 text-[0.6875rem] text-danger-500/90 whitespace-nowrap"
                            title={t('The next run re-runs from here')}
                          >
                            <i className={`${ICONS.branch} size-3 shrink-0`} aria-hidden="true" />
                            {t('branches here')}</span>
                        )}
                        {r.action === 'invalidated' && !r.isDocument && !r.what && (
                          <span
                            className="inline-flex items-center gap-1 text-[0.6875rem] text-warning-600/90 whitespace-nowrap"
                            title={t('Re-runs on every run')}
                          >
                            <i className={`${ICONS.pin} size-3 shrink-0`} aria-hidden="true" />
                            {t('re-run pin')}</span>
                        )}
                        {recordDetails(r).map(([label, value]) => (
                          <span
                            key={label}
                            className={`inline-flex items-center gap-1 min-w-0 text-[0.6875rem] ${red ? 'text-danger-700/70' : 'text-ink-muted'}`}
                            title={`${label}: ${value}`}
                          >
                            <i
                              className={`${DETAIL_ICONS[label] ?? ICONS.threeDots} size-3 shrink-0 ${red ? 'text-danger-400' : 'text-ink-faint'}`}
                              aria-hidden="true"
                            />
                            <span className="truncate max-w-[10rem]">{value}</span>
                          </span>
                        ))}
                        <span className="flex-1" aria-hidden="true" />
                        <span
                          className={`text-[0.6875rem] tabular-nums whitespace-nowrap shrink-0 ${red ? 'text-danger-700' : 'text-ink-muted'}`}
                          title={r.when}
                        >
                          {shortWhen(r.when) ?? '—'}
                        </span>
                        {/* Every row keeps the button's room, so the times stand in one column. */}
                        <span className="size-3.5 shrink-0">
                          {r.standing && (
                            <button
                              type="button"
                              onClick={(event) => { event.stopPropagation(); void invalidate(r); }}
                              className="text-ink-faint hover:text-danger-600 transition-colors cursor-pointer"
                              title={t('Invalidate: the next run re-runs this step and what depends on it')}
                              aria-label={t('Invalidate {action} record of {name}', { action: r.action, name: r.scopeLabel })}
                            >
                              <i className={`${ICONS.close} size-3.5 block`} aria-hidden="true"></i>
                            </button>
                          )}
                        </span>
                      </div>
                      {r.note && (
                        <p className={`pt-0.5 px-0 text-xs italic ${red ? 'text-danger-500/80' : 'text-ink-muted'}`}>{r.note}</p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
            {visible.length > 0 && (
              <p className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[0.6875rem] text-ink-muted" data-testid="provenance-legend">
                {MARKS.map(({ mark, label }) => (
                  <span key={mark} className="inline-flex items-center gap-1">
                    <Mark mark={mark} className="shrink-0 text-ink-faint" />
                    {label}
                  </span>
                ))}
              </p>
            )}
    </>
  );
}
