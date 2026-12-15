import { dryHost } from '@core/engine/dry';
import { Graph } from '@core/engine/graph';
import { Stuck, type Host } from '@core/engine/host';
import { STILL } from '@core/engine/machine';
import type { Plan } from '@core/engine/plan';
import { Walk } from '@core/engine/walk';

export type Finding = { message: string; path: string[] };

export type Exploration = {
  /** The runs walked, each a different sequence of choices. */
  runs: number;
  /** Whether every sequence was walked, within `maxRuns`. */
  complete: boolean;
  findings: Finding[];
};

export type ExploreOptions = {
  /** The runs to walk at most: the choices multiply. */
  maxRuns?: number;
  /** Two passes of a repeating activity show what repeating does. */
  maxPasses?: number;
};

/** Soundness by walking: each decision made by data or chance is a free choice, so a path the data never takes may still be reported. */
export async function explore(plan: Plan, { maxRuns = 2000, maxPasses = 2 }: ExploreOptions = {}): Promise<Exploration> {
  const graph = new Graph(plan);
  // A step may fail only where an error boundary event catches it; in a caught activity, its first step stands for all.
  const catching = new Set([...graph.boundaries].filter(([, boundaries]) => boundaries.some((boundary) => (boundary.events ?? []).includes('errorEventDefinition'))).map(([id]) => id));
  const around = new Map([...graph.walked].map((id) => [id, graph.enclosing(id).find((activity) => catching.has(activity))]));
  const findings = new Map<string, Finding>();
  let script: number[] = [];
  let runs = 0;
  for (;;) {
    runs += 1;
    const widths: number[] = [];
    const path: string[] = [];
    const passes = new Map<string, number>();
    const choose = (at: string, options: string[]): string => {
      if (at.endsWith(':again') && (passes.get(at) ?? 1) >= maxPasses) return 'done';
      const k = widths.length;
      widths.push(options.length);
      if (k >= script.length) script.push(0);
      const chosen = options[script[k]];
      if (at.endsWith(':again') && chosen === 'again') passes.set(at, (passes.get(at) ?? 1) + 1);
      path.push(describe(at, chosen));
      return chosen;
    };
    // Caught activities whose first step has had its chance to fail this run.
    const tried = new Set<string>();
    const fails = (id: string): boolean => {
      const outer = catching.has(id) ? undefined : around.get(id);
      if (!catching.has(id) && (!outer || tried.has(outer))) return false;
      if (outer) tried.add(outer);
      return choose(`${id}:fails`, ['ok', 'fails']) === 'fails';
    };
    const dry = dryHost(plan, STILL);
    const host: Host = {
      ...dry,
      choose,
      perform: async (id, values, step) => {
        // A pool that could not answer fails the step that asked it.
        const failing = graph.walked.has(id) ? id : step.asker?.step;
        if (failing && graph.walked.has(failing) && fails(failing)) throw new Error(`${failing} failed`);
        return dry.perform(id, values, step);
      },
      // A timer event passes at once; one at a boundary event runs out or not.
      wait: (_ms, _signal, at) => (graph.elements[at]?.type === 'boundaryEvent' && choose(`${at}:due`, ['not', 'due']) === 'not'
        ? new Promise(() => undefined) : Promise.resolve()),
    };
    const walk = new Walk(plan, host, { seed: null, oneInstance: true, maxSteps: 200 });
    try {
      await walk.run();
      for (const flow of walk.untaken()) note(`a message along ${flow} is sent and nothing takes it`, path);
    } catch (error) {
      if (error instanceof Stuck) note(error.message, path);
    }
    // The next sequence: the last choice with an option left takes it, and what follows starts over.
    script = script.slice(0, widths.length);
    while (script.length > 0 && script[script.length - 1] + 1 >= widths[script.length - 1]) script.pop();
    if (script.length === 0) return { runs, complete: true, findings: [...findings.values()] };
    if (runs >= maxRuns) return { runs, complete: false, findings: [...findings.values()] };
    script[script.length - 1] += 1;
  }

  function note(message: string, path: string[]): void {
    if (!findings.has(message)) findings.set(message, { message, path: [...path] });
  }
}

/** A choice, as a path names it: `Gate → F_No`, `Play fails`, `Block again`, `Timer due`, `Task ends at Failed`. */
function describe(at: string, chosen: string): string {
  const [id, what] = at.split(':'); // eslint-disable-line no-restricted-syntax -- a place in a run (`Task:ends`), no qualified name
  if (!what) return `${id} → ${chosen}`;
  if (what === 'ends') return chosen === 'none' ? `${id} ends` : `${id} ends at ${chosen}`;
  if (what === 'again') return `${id} ${chosen === 'again' ? 'again' : 'done'}`;
  if (what === 'fails') return `${id} ${chosen === 'fails' ? 'fails' : 'succeeds'}`;
  return `${id} ${chosen}`;
}
