import type { Host } from '@core/engine/host';

/**
 * The machine's own time, the one place the engine names it: a walk reads no clock its host did not hand it. A host that
 * keeps no clock of its own spreads this into itself (`{ ...MACHINE, claim, perform, … }`).
 */
export const MACHINE: Pick<Host, 'clock' | 'stopwatch' | 'wait'> = {
  clock: () => Date.now(),
  stopwatch: () => performance.now(),
  wait: (ms, signal) => new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  }),
};

/** No time passes: a clock that stands at the epoch, for a walk whose every decision is made for it (`explore`), so the
 * same choices walk the same run. */
export const STILL: Pick<Host, 'clock' | 'stopwatch'> = {
  clock: () => 0,
  stopwatch: () => 0,
};
