import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { useRevision, useSelection } from '@modeler/app/editor/hooks';
import { collectScheduleRows, tickLabel, unscheduledSteps } from '@modeler/app/schedule/rows';
import { OPEN_H, PITCH, ROW_H, ROW_PAD, ancestorsOf, axisTicks, dependencyPath, layoutSchedule } from '@modeler/features/schedule/layout';
import { dialog as d } from '@modeler/app/ui/styles';
import { ICONS } from '@modeler/app/icons';
import { DEFAULT_FILL, DEFAULT_STROKE } from '@modeler/app/shape/colors';
import { showElement } from '@modeler/app/views/hooks';
import { view as v } from '@modeler/app/views/styles';
import { t } from '@modeler/app/i18n';

/** What an empty schedule offers: a length for every step, to change from there. */
const TYPICAL = 'PT5M';

const MIN_CHART_W = 320;
/** Room one tick label needs, so the axis picks a step whose labels never overlap. */
const TICK_W = 56;
/** The label column hugs the widest label, up to this; a wider one wraps. */
const LABEL_MAX = 200;
const LABEL_PAD = 12;
/** How far a row inside a group sits in from its group's label. */
const INDENT = 14;

/** The attributes of a figure centred on a point. */
function figureAt(x: number, y: number) {
  return { x, y, textAnchor: 'middle', dominantBaseline: 'central', fontSize: 10, pointerEvents: 'none' } as const;
}

/** The rendered width of `text` in `font`, read off `measurer`; a guess where the browser gave none. */
function textWidth(measurer: CanvasRenderingContext2D | null, text: string, font: string): number {
  if (!measurer) return text.length * 6;
  measurer.font = font;
  return measurer.measureText(text).width;
}

/**
 * The schedule, a tab of the views dialog: every element carrying an onset, a duration or a progress on one
 * axis, one without an onset starting where the steps before it end, and an arrow where a flow joins two. A pool, a lane
 * or a sub-process holding scheduled elements is a group that folds to one bar. The selection's rows are marked, and a
 * press on a row shows its element on the canvas.
 */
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

  // The chart fills the dialog: re-measured when the body resizes, which is what maximizing does to it.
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
  // Off screen, for the widths of the labels and of the figures on the bars.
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
                  <button type="button" className={v.emptyAction} onClick={giveLengths}>{t('Give each step 5 min')}</button>
                )}
              </div>
            ) : (
              <div ref={bodyRef} className="pr-2">
                <div className="overflow-x-auto">
                  <svg width={labelW + chartW + TICK_W / 2} height={height} role="img" aria-label={t('Schedule chart')}>
                    <defs>
                      {/* The canvas's directed-association head, in the stroke of the path that carries it, small enough to sit in the gap between two rows. */}
                      <marker id="schedule-arrow" markerWidth={7} markerHeight={7} refX={6} refY={3.5} orient="auto" markerUnits="userSpaceOnUse">
                        <path d="M1,1 L6,3.5 L1,6" fill="none" stroke="context-stroke" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
                      </marker>
                    </defs>
                    {scale && (
                      <g transform={`translate(${labelW}, ${axisY})`}>
                        <line x1={0} x2={chartW} y1={0} y2={0} stroke={DEFAULT_STROKE} strokeWidth={1} />
                        {ticks.map((t) => (
                          <g key={t} transform={`translate(${at(t)}, 0)`}>
                            <line y1={0} y2={4} stroke={DEFAULT_STROKE} strokeWidth={1} />
                            <text y={15} textAnchor="middle" fontSize={10} style={{ fill: 'var(--sf-ink-muted)' }}>{tickLabel(t)}</text>
                          </g>
                        ))}
                      </g>
                    )}
                    {bands.map((b) => (
                      <rect key={b.id} x={b.x} y={b.y} width={b.w} height={b.h} fill={b.stroke} fillOpacity={0.08} pointerEvents="none" />
                    ))}
                    {/* An arrow in its source's colour but lighter, so it reads as that bar's continuation without competing with it. */}
                    {edges.map((e) => (
                      <path key={e.key} d={dependencyPath(e.a, e.b)} fill="none" stroke={e.a.stroke} strokeWidth={1.5} opacity={0.55} markerEnd="url(#schedule-arrow)">
                        <title>{t('{step} after {before}', { step: labelOf.get(e.to) ?? '', before: labelOf.get(e.from) ?? '' })}</title>
                      </path>
                    ))}
                    {visible.map((r) => {
                      const { x, y, w } = bars.get(r.id)!;
                      const depth = ancestors.get(r.id)!.length;
                      const progressW = r.progressPct !== undefined ? (w * r.progressPct) / 100 : 0;
                      // The bar wears the element's style: its fill, its stroke as the border and as the progress.
                      const fill = r.fill ?? DEFAULT_FILL;
                      const stroke = r.stroke ?? DEFAULT_STROKE;
                      // An open group's bar hangs an ear off each end, over the rows it spans: one outline with a rounded top,
                      // so the progress fills into the ears and the border alone draws the rest. Any other bar is rounded all round.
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
                          {/* HTML, so a long name wraps onto a second line (the row's full pitch) and ends in an ellipsis past that. */}
                          <foreignObject x={0} y={y - ROW_PAD / 2} width={labelW - 8} height={PITCH}>
                            {/* The caption as the diagram draws it: a shape's inside caption at 12/500, an outside one at 11/400, in the element's own font. */}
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
                          {/* The figure, when the bar has room for it: in the bar's ink, and in its paper where it crosses the filled part. */}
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
