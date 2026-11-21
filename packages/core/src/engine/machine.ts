import type { Host } from '@core/engine/host';

/**
 * The machine's own time and chance, the one place the engine names them: a walk reads no clock and draws no number its
 * host did not hand it. A host that keeps none of its own spreads this into itself (`{ ...MACHINE, claim, perform, … }`).
 * The canvas names neither: a study opened with no clock tells the time by this one.
 */
export const MACHINE: Pick<Host, 'clock' | 'stopwatch' | 'random' | 'wait'> = {
  clock: () => Date.now(),
  stopwatch: () => performance.now(),
  random: () => Math.random(),
  wait: (ms, signal) => new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  }),
};

/** No time passes and nothing is left to chance: a clock that stands at the epoch and a draw that is always the first,
 * for a walk whose every decision is made for it (`explore`), so the same choices walk the same run. */
export const STILL: Pick<Host, 'clock' | 'stopwatch' | 'random'> = {
  clock: () => 0,
  stopwatch: () => 0,
  random: () => 0,
};
