import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { useRevision, useSelection } from '@modeler/app/editor/hooks';
import { collectScheduleRows, tickLabel, unscheduledSteps } from '@modeler/app/schedule/rows';
import { OPEN_H, PITCH, ROW_H, ROW_PAD, ancestorsOf, axisTicks, dependencyPath, layoutSchedule } from '@modeler/features/schedule/layout';
import { dialog as d } from '@modeler/app/ui/styles';
import { ICONS } from '@modeler/app/icons';
import { INK } from '@canvas/index.ts';
import { showElement } from '@modeler/app/views/hooks';
import { view as v } from '@modeler/app/views/styles';
import { t } from '@modeler/app/i18n';

/** The length the empty schedule's button gives every step. */
const TYPICAL = 'PT5M';

const MIN_CHART_W = 320;
/** Room one tick label needs, so the axis picks a step whose labels never overlap. */
const TICK_W = 56;
/** The label column hugs the widest label, up to this; a wider one wraps. */
const LABEL_MAX = 200;
const LABEL_PAD = 12;
/** How far a row inside a group sits in from its group's label. */
const INDENT = 14;

function figureAt(x: number, y: number) {
  return { x, y, textAnchor: 'middle', dominantBaseline: 'central', fontSize: 10, pointerEvents: 'none' } as const;
}

/** A guess where the browser gives no 2D context. */
function textWidth(measurer: CanvasRenderingContext2D | null, text: string, font: string): number {
  if (!measurer) return text.length * 6;
  measurer.font = font;
  return measurer.measureText(text).width;
}

/** A step without an onset starts where the steps before it end; a pool, lane or sub-process holding scheduled ones folds to one bar. */
export function ScheduleView() {
  const modeler = useModeler();
  const version = useRevision(modeler);
  const selection = useSelection(modeler);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` stands in for the study
  const rows = useMemo(() => collectScheduleRows(modeler), [modeler, version]);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => setCollapsed((prev) => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const ancestors = useMemo(() => ancestorsOf(rows), [rows]);

  // Re-measured as the body resizes, which maximizing the dialog does.
  const bodyRef = useRef<HTMLDivElement>(null);
  const [bodyW, setBodyW] = useState(776);
  const hasRows = rows.length > 0;
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setBodyW(Math.floor(entry.contentRect.width)));
    observer.observe(body);
    return () => observer.disconnect();
  }, [hasRows]);
  const fontFamily = useMemo(() => getComputedStyle(document.body).fontFamily, []);
  // Measures labels and bar figures off screen.
  const measurer = useMemo(() => document.createElement('canvas').getContext('2d'), []);
  const labelW = useMemo(() => {
    const widest = Math.max(0, ...rows.map((r) => textWidth(measurer, r.label, `12px ${fontFamily}`) + INDENT * (ancestors.get(r.id)!.length + (r.group ? 1 : 0))));
    return Math.min(LABEL_MAX, Math.ceil(widest) + LABEL_PAD);
  }, [rows, ancestors, fontFamily, measurer]);
  // Half a tick label past the axis end, so the last label is whole.
  const chartW = Math.max(MIN_CHART_W, bodyW - labelW - TICK_W / 2);

  const { visible, scale, at, bars, axisY, height, bands, edges } = layoutSchedule(rows, ancestors, collapsed, labelW, chartW);
  const ticks = scale ? axisTicks(scale.min, scale.max, Math.max(2, Math.floor(chartW / TICK_W))) : [];
  const labelOf = new Map(rows.map((r) => [r.id, r.label]));

  const giveLengths = () => modeler.study.batch({
    steps: unscheduledSteps(modeler).map((id) => ({ tool: 'set', args: { id, attribute: 'studyflow:duration', value: TYPICAL } })),
  });

  return (
    <>
            {!hasRows ? (
              <div className={v.empty}>
                <p>{t('No step has a length yet.')}</p>
                {unscheduledSteps(modeler).length > 0 && (
                  <button type="button" className={v.emptyAction} onClick={giveLengths}>{t('Give Each Step 5 min')}</button>
                )}
              </div>
            ) : (
              <div ref={bodyRef} className="pr-2">
                <div className="overflow-x-auto">
                  <svg width={labelW + chartW + TICK_W / 2} height={height} role="img" aria-label={t('Schedule chart')}>
                    <defs>
                      {/* The canvas's directed-association head, small enough for the gap between two rows. */}
                      <marker id="schedule-arrow" markerWidth={7} markerHeight={7} refX={6} refY={3.5} orient="auto" markerUnits="userSpaceOnUse">
                        <path d="M1,1 L6,3.5 L1,6" fill="none" stroke="context-stroke" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
                      </marker>
                    </defs>
                    {scale && (
                      <g transform={`translate(${labelW}, ${axisY})`}>
                        <line x1={0} x2={chartW} y1={0} y2={0} stroke={INK.stroke} strokeWidth={1} />
                        {ticks.map((t) => (
                          <g key={t} transform={`translate(${at(t)}, 0)`}>
                            <line y1={0} y2={4} stroke={INK.stroke} strokeWidth={1} />
                            <text y={15} textAnchor="middle" fontSize={10} style={{ fill: 'var(--sf-ink-muted)' }}>{tickLabel(t)}</text>
                          </g>
                        ))}
                      </g>
                    )}
                    {bands.map((b) => (
                      <rect key={b.id} x={b.x} y={b.y} width={b.w} height={b.h} fill={b.stroke} fillOpacity={0.08} pointerEvents="none" />
                    ))}
                    {/* Lighter than its source's bar, so it reads as that bar's continuation without competing with it. */}
                    {edges.map((e) => (
                      <path key={e.key} d={dependencyPath(e.a, e.b)} fill="none" stroke={e.a.stroke} strokeWidth={1.5} opacity={0.55} markerEnd="url(#schedule-arrow)">
                        <title>{t('{step} after {before}', { step: labelOf.get(e.to) ?? '', before: labelOf.get(e.from) ?? '' })}</title>
                      </path>
                    ))}
                    {visible.map((r) => {
                      const { x, y, w } = bars.get(r.id)!;
                      const depth = ancestors.get(r.id)!.length;
                      const progressW = r.progressPct !== undefined ? (w * r.progressPct) / 100 : 0;
                      // The element's stroke is both the border and the progress.
                      const fill = r.fill ?? INK.fill;
                      const stroke = r.stroke ?? INK.stroke;
                      // An open group's bar is one outline with an ear off each end, so its progress, clipped to it, fills the ears too.
                      const open = r.group && !collapsed.has(r.id);
                      const h = open ? OPEN_H : ROW_H;
                      const outline = open
                        ? `M ${x} ${y + h + 6} V ${y + 3} q 0 -3 3 -3 H ${x + w - 3} q 3 0 3 3 V ${y + h + 6} L ${x + w - 7} ${y + h} H ${x + 7} Z`
                        : undefined;
                      return (
                        <g key={r.id} className="cursor-pointer" onClick={() => showElement(modeler, r.id)} data-selected={selection.includes(r.id) || undefined}>
                          {selection.includes(r.id) && (
                            <rect x={0} y={y - ROW_PAD / 2} width={labelW + chartW} height={PITCH} rx={4} className="fill-accent/10" />
                          )}
                          {/* HTML, so a long name wraps to two lines and ends in an ellipsis. */}
                          <foreignObject x={0} y={y - ROW_PAD / 2} width={labelW - 8} height={PITCH}>
                            {/* As the canvas draws captions: inside a shape at 12/500, outside at 11/400. */}
                            <div
                              title={r.label}
                              style={{
                                paddingLeft: depth * INDENT,
                                fontSize: r.external ? 11 : 12,
                                fontWeight: r.font?.bold ? 700 : r.external ? 400 : 500,
                                fontStyle: r.font?.italic ? 'italic' : undefined,
                                color: r.font?.color ?? r.stroke ?? 'var(--sf-ink-text)',
                              }}
                              className="flex h-full items-center leading-4"
                            >
                              <span className="flex items-start">
                                {/* The caret sits on the first line, at the text's own size. */}
                                {r.group && (
                                  <button type="button" onClick={(event) => { event.stopPropagation(); toggle(r.id); }} className={`${d.titleAction} mr-1.5 flex h-4 shrink-0 items-center`} aria-expanded={!collapsed.has(r.id)} aria-label={collapsed.has(r.id) ? t('Expand') : t('Collapse')}>
                                    <i className={`${ICONS.chevronRight} size-2.5 block transition-transform ${collapsed.has(r.id) ? '' : 'rotate-90'}`}></i>
                                  </button>
                                )}
                                <span className="line-clamp-2">{r.label}</span>
                              </span>
                            </div>
                          </foreignObject>
                          {outline ? (
                            <>
                              <path d={outline} fill={fill} stroke={stroke} strokeWidth={1.5} strokeLinejoin="round" />
                              <clipPath id={`schedule-bar-${r.id}`}><path d={outline} /></clipPath>
                            </>
                          ) : (
                            <rect x={x} y={y} width={w} height={ROW_H} fill={fill} stroke={stroke} strokeWidth={1.5} rx={3} />
                          )}
                          {progressW > 0 && (
                            <rect x={x} y={y} width={progressW} height={h + (outline ? 6 : 0)} fill={stroke} rx={outline ? 0 : 3} clipPath={outline ? `url(#schedule-bar-${r.id})` : undefined} />
                          )}
                          {/* Drawn twice, in the stroke and in the fill clipped to the progress, so it reads across both. */}
                          {r.progressText && w >= textWidth(measurer, r.progressText, `10px ${fontFamily}`) + 8 && (
                            <>
                              <text {...figureAt(x + w / 2, y + h / 2)} fill={stroke}>{r.progressText}</text>
                              {progressW > 0 && (
                                <>
                                  <clipPath id={`schedule-done-${r.id}`}>
                                    <rect x={x} y={y} width={progressW} height={h} />
                                  </clipPath>
                                  <text {...figureAt(x + w / 2, y + h / 2)} fill={fill} clipPath={`url(#schedule-done-${r.id})`}>
                                    {r.progressText}
                                  </text>
                                </>
                              )}
                            </>
                          )}
                          <title>
                            {[
                              r.onset && `onset: ${r.onset}`,
                              r.duration && `duration: ${r.duration}`,
                              r.progress && `progress: ${r.progress}`,
                            ].filter(Boolean).join(' • ')}
                          </title>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>
            )}
    </>
  );
}
