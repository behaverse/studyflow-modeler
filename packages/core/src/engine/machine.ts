import type { Host } from '@core/engine/host';

/** The one place the engine names the machine's time and chance; a host with none of its own spreads this into itself. */
export const MACHINE: Pick<Host, 'clock' | 'stopwatch' | 'random' | 'wait'> = {
  clock: () => Date.now(),
  stopwatch: () => performance.now(),
  random: () => Math.random(),
  wait: (ms, signal) => new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  }),
};

/** A clock at the epoch and a draw that is always the first, so the same choices walk the same run (`explore`). */
export const STILL: Pick<Host, 'clock' | 'stopwatch' | 'random'> = {
  clock: () => 0,
  stopwatch: () => 0,
  random: () => 0,
};
