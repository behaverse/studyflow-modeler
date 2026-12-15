import type { Row } from '@modeler/app/schedule/rows';
import { INK } from '@canvas/index.ts';

const TICK_STEPS_MIN = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080];

/** Ticks in minutes, at the smallest step giving at most `maxTicks`. */
export function axisTicks(min: number, max: number, maxTicks = 8): number[] {
  const range = Math.max(1, max - min);
  let step = TICK_STEPS_MIN.find((s) => range / s <= maxTicks) ?? TICK_STEPS_MIN[TICK_STEPS_MIN.length - 1];
  // Past the table (a study of months), whole weeks doubled until they fit.
  while (range / step > maxTicks) step *= 2;
  const ticks: number[] = [];
  for (let t = Math.ceil(min / step) * step; t <= max + 1e-9; t += step) ticks.push(t);
  return ticks;
}

export const ROW_H = 20;
export const ROW_PAD = 12;
export const PITCH = ROW_H + ROW_PAD;
/** Slimmer, so an open group's ears drop to the full row height. */
export const OPEN_H = ROW_H - 6;
const AXIS_H = 22;
/** How far an arrow steps out of the bar it leaves before it can turn back. */
const STUB = 8;

export type Bar = { x: number; y: number; w: number; stroke: string };

/** Each corner a quarter-curve, shrunk to fit a short leg. */
function roundedPolyline(pts: [number, number][]): string {
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1];
    const [cx, cy] = pts[i];
    const [nx, ny] = pts[i + 1];
    const r = Math.min(8, Math.hypot(cx - px, cy - py) / 2, Math.hypot(nx - cx, ny - cy) / 2);
    const ax = cx - Math.sign(cx - px) * r;
    const ay = cy - Math.sign(cy - py) * r;
    const bx = cx + Math.sign(nx - cx) * r;
    const by = cy + Math.sign(ny - cy) * r;
    d += ` L ${ax} ${ay} Q ${cx} ${cy} ${bx} ${by}`;
  }
  return `${d} L ${pts[pts.length - 1][0]} ${pts[pts.length - 1][1]}`;
}

/** Across, then into the waiting bar; one that ends first is reached back through the gap before its row, never over a bar. */
export function dependencyPath(from: Bar, to: Bar): string {
  const x0 = from.x + from.w;
  const y0 = from.y + ROW_H / 2;
  const down = to.y > from.y;
  const y1 = down ? to.y : to.y + ROW_H;
  // The landing keeps off the waiting bar's rounded ends, as far as a narrow bar allows.
  const inset = Math.min(6, to.w / 2);
  const x1 = Math.min(Math.max(to.x + inset, x0), to.x + to.w - inset);
  // ponytail: the drop at x1 crosses whatever bars lie between the two rows; route around them if it ever matters.
  if (x0 <= to.x + to.w) return roundedPolyline([[x0, y0], [x1, y0], [x1, y1]]);
  const yGap = down ? to.y - ROW_PAD / 2 : to.y + ROW_H + ROW_PAD / 2;
  return roundedPolyline([[x0, y0], [x0 + STUB, y0], [x0 + STUB, yGap], [to.x + inset, yGap], [to.x + inset, y1]]);
}

/** Each row's groups, outermost first. */
export function ancestorsOf(rows: readonly Row[]): Map<string, string[]> {
  const of = new Map<string, string[]>();
  for (const r of rows) of.set(r.id, r.parent ? [...of.get(r.parent) ?? [], r.parent] : []);
  return of;
}

export type ScheduleLayout = {
  /** None under a folded group. */
  visible: Row[];
  /** In minutes; none when no row has an onset, and bars then start at the axis. */
  scale?: { min: number; max: number };
  /** A minute's x from the axis's start. */
  at: (min: number) => number;
  bars: Map<string, Bar>;
  axisY: number;
  height: number;
  /** An open group's column: its bar's span, drawn faintly down over the rows inside it. */
  bands: { id: string; x: number; y: number; w: number; h: number; stroke: string }[];
  /** One per pair of drawn bars; a row under a folded group hands its arrows to the outermost folded group. */
  edges: { key: string; from: string; to: string; a: Bar; b: Bar }[];
};

/** One chart for every pool and lane, so an arrow can run between them, over one axis. */
export function layoutSchedule(rows: readonly Row[], ancestors: ReadonlyMap<string, string[]>, collapsed: ReadonlySet<string>, labelW: number, chartW: number): ScheduleLayout {
  const visible = rows.filter((r) => !ancestors.get(r.id)!.some((id) => collapsed.has(id)));
  const onsets = rows.map((r) => r.onsetMin).filter((v): v is number => v !== undefined);
  const ends = rows.map((r) => (r.onsetMin !== undefined ? r.onsetMin + (r.durationMin ?? 0) : undefined)).filter((v): v is number => v !== undefined);
  const scale = onsets.length > 0 ? { min: Math.min(...onsets), max: Math.max(...ends, ...onsets) } : undefined;
  const range = scale ? Math.max(1, scale.max - scale.min) : 1;
  const at = (min: number) => ((min - (scale?.min ?? 0)) / range) * chartW;

  const bars = new Map<string, Bar>();
  let y = 4;
  for (const r of visible) {
    const x = scale && r.onsetMin !== undefined ? labelW + at(r.onsetMin) : labelW;
    const w = scale && r.onsetMin !== undefined && r.durationMin !== undefined
      ? Math.max(2, at(r.onsetMin + r.durationMin) - at(r.onsetMin))
      : (r.durationMin !== undefined ? 24 : 6);
    bars.set(r.id, { x, y, w, stroke: r.stroke ?? INK.stroke });
    y += PITCH;
  }
  const axisY = y + 2;
  const height = axisY + (scale ? AXIS_H : 0) + 4;

  const bands = visible.filter((g) => g.group && !collapsed.has(g.id)).map((g) => {
    const bar = bars.get(g.id)!;
    const bottom = Math.max(...visible.filter((r) => ancestors.get(r.id)!.includes(g.id)).map((r) => bars.get(r.id)!.y + ROW_H));
    return { id: g.id, x: bar.x, w: bar.w, y: bar.y + OPEN_H, h: bottom - bar.y - OPEN_H, stroke: bar.stroke };
  });

  const shown = (id: string) => ancestors.get(id)!.find((g) => collapsed.has(g)) ?? id;
  const edges = [...new Map(rows.flatMap((r) => r.after.flatMap((after) => {
    const from = shown(after);
    const to = shown(r.id);
    const a = bars.get(from);
    const b = bars.get(to);
    return a && b && from !== to ? [[`${from}->${to}`, { key: `${from}->${to}`, from, to, a, b }] as const] : [];
  }))).values()];

  return { visible, scale, at, bars, axisY, height, bands, edges };
}
