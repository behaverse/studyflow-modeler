/** BPMN's `timeDuration`, `timeDate` or `timeCycle`, each ISO 8601 text. */
export type Timer = { duration?: string; date?: string; cycle?: string };

const DURATION = /^P(?=\d|T\d)(?:(\d+(?:\.\d+)?)Y)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)W)?(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/;
const DAY = 86_400_000;
/** A month is 30 days, a year 365. */
const UNITS = [365 * DAY, 30 * DAY, 7 * DAY, DAY, 3_600_000, 60_000, 1000];

/** An ISO 8601 duration (`PT5M`, `P21D`) in milliseconds. */
export function durationMs(text: string): number | undefined {
  const parts = DURATION.exec(text.trim());
  if (!parts) return undefined;
  return Math.round(parts.slice(1).reduce((sum, part, index) => sum + (part ? Number(part) * UNITS[index] : 0), 0));
}

/** A cycle waits for its first firing (`R3/PT10M`); a cron schedule passes at once. */
export function timerDelay(timer: Timer, now: number): number {
  if (timer.duration !== undefined) {
    const ms = durationMs(timer.duration);
    if (ms === undefined) throw new Error(`a timer's duration is ISO 8601 (PT5M, P21D), not ${JSON.stringify(timer.duration)}`);
    return ms;
  }
  if (timer.date !== undefined) {
    const at = Date.parse(timer.date.trim());
    if (Number.isNaN(at)) throw new Error(`a timer's date is ISO 8601 (2026-10-01T09:00:00Z), not ${JSON.stringify(timer.date)}`);
    return Math.max(0, at - now);
  }
  return durationMs((timer.cycle ?? '').trim().split('/').find((part) => part.startsWith('P')) ?? '') ?? 0;
}

/** `R3/PT10M` fires three times, ten minutes apart, `R/PT10M` without end; a cron schedule is not a repeating interval. */
export function cycleOf(timer: Timer): { repeats: number; ms: number } | undefined {
  const parts = (timer.cycle ?? '').trim().split('/');
  const repeat = /^R(\d*)$/.exec(parts[0] ?? '');
  const ms = durationMs(parts.find((part) => part.startsWith('P')) ?? '');
  if (!repeat || ms === undefined) return undefined;
  return { repeats: repeat[1] ? Number(repeat[1]) : Infinity, ms };
}
