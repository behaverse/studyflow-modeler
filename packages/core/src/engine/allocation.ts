import { digestOf } from '@core/digest';
import { GATEWAY_TYPES, type Graph } from '@core/engine/graph';
import type { Thread, WalkOptions } from '@core/engine/host';
import type { Plan, PlanElement } from '@core/engine/plan';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number in [0, 1) that `key` alone decides: mulberry32 seeded with the FNV-1a hash of the key. */
function uniform(key: string): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(key)) {
    hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  }
  return mulberry32(hash)();
}

/** Depends on nothing else, so a participant draws the same whatever the others do, in any runtime and on any re-run. */
export function draw(seed: number | string, gatewayId: string, participant: number, visit: number): number {
  return uniform(`${seed}:${gatewayId}:${participant}:${visit}`);
}

/** The arm a draw `u` in [0, 1) takes, by cumulative weight. */
export function pick(u: number, weights: number[]): number {
  if (new Set(weights).size === 1) return Math.floor(u * weights.length);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let reached = 0;
  for (let arm = 0; arm < weights.length; arm += 1) {
    reached += weights[arm];
    if (reached > u * total) return arm;
  }
  return weights.length - 1;
}

/** Block `block` (0-based), each arm as often as its share of the ratio, shuffled by Fisher-Yates. */
export function permutedBlock(seed: number | string | undefined, sequence: string, block: number, weights: number[], size: number, random: () => number): number[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const arms = weights.flatMap((weight, arm) => Array.from({ length: Math.floor(size / total) * weight }, () => arm));
  for (let i = arms.length - 1; i > 0; i -= 1) {
    const u = seed === undefined ? random() : uniform(`${seed}:${sequence}:block${block}:${i}`);
    const j = Math.floor(u * (i + 1));
    [arms[i], arms[j]] = [arms[j], arms[i]];
  }
  return arms;
}

/** `n` is 1-based; 2:1 deals A, A, B, A, A, B, … */
export function alternated(n: number, weights: number[]): number {
  const turn = weights.flatMap((weight, arm) => Array.from({ length: weight }, () => arm));
  return turn[(n - 1) % turn.length];
}

/** How often minimization takes an arm of least imbalance; otherwise it takes one of the other arms. */
export const MINIMIZATION_PROBABILITY = 0.8;

/** Pocock–Simon minimization by the range method; `counts[f][a]` is how many before this participant, at its level
 * of factor f, took arm a. */
export function minimized(counts: number[][], u: number): number {
  const arms = counts[0].map((_count, arm) => arm);
  const imbalance = arms.map((arm) => counts.reduce((sum, row) => {
    const after = row.map((count, other) => count + (other === arm ? 1 : 0));
    return sum + Math.max(...after) - Math.min(...after);
  }, 0));
  const lowest = Math.min(...imbalance);
  const least = arms.filter((arm) => imbalance[arm] === lowest);
  const others = arms.filter((arm) => !least.includes(arm));
  if (others.length === 0) return least[Math.floor(u * least.length)];
  const p = MINIMIZATION_PROBABILITY;
  return u < p ? least[Math.floor((u / p) * least.length)] : others[Math.floor(((u - p) / (1 - p)) * others.length)];
}

export type Allocation = {
  algorithm: 'simple' | 'block' | 'alternation' | 'minimization';
  /** The arms' weights, in branch order. */
  weights: number[];
  size: number;
  /** Block and alternation deal within each combination of levels; minimization balances the arms on each factor. */
  factors: string[];
  /** The gateway draws from a seed of its own, which the file shows only as this digest. */
  seedDigest?: string;
};

const ALGORITHMS = ['simple', 'block', 'alternation', 'minimization'] as const;

/** An allocation the walk cannot apply as written is an error before the walk. */
export function allocationOf(gateway: PlanElement, arms: number): Allocation {
  const ext = gateway.extensions[0]?.attributes ?? {};
  const read = (name: string): string | undefined => (typeof ext[name] === 'string' && ext[name] ? ext[name] as string : undefined);
  const label = gateway.name || gateway.id;
  const ratio = read('allocationRatio') ?? Array.from({ length: arms }, () => '1').join(':');
  const parts = ratio.split(':').map((part) => part.trim()); // eslint-disable-line no-restricted-syntax -- a ratio (`2:1`), no qualified name
  if (parts.length !== arms || !parts.every((part) => /^\d+$/.test(part) && Number(part) > 0)) {
    throw new Error(`'${label}' has allocationRatio '${ratio}': it wants one positive whole number per outgoing branch, `
      + `in branch order, and the gateway has ${arms}.`);
  }
  const weights = parts.map(Number);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const algorithm = (read('algorithm') ?? 'simple') as Allocation['algorithm'];
  if (!ALGORITHMS.includes(algorithm)) {
    throw new Error(`'${label}' has algorithm '${algorithm}', which the walk does not know: ${ALGORITHMS.join(', ')}.`);
  }
  const size = Number(read('blockSize') ?? 4);
  if (algorithm === 'block' && (size < 1 || size % total)) {
    throw new Error(`'${label}' allocates in blocks of ${size}, which cannot hold its ${arms} arms in the ratio ${ratio}: `
      + `make blockSize a multiple of ${total}.`);
  }
  const factors = (read('stratifyBy') ?? '').split(',').map((factor) => factor.trim()).filter(Boolean);
  if (algorithm === 'simple' && factors.length > 0) {
    throw new Error(`'${label}' stratifies by ${factors.join(', ')} under simple randomization, which draws each `
      + 'participant alone, so strata change nothing: allocate in blocks (algorithm: block), by minimization, or drop stratifyBy.');
  }
  if (algorithm === 'minimization' && factors.length === 0) {
    throw new Error(`'${label}' allocates by minimization, which balances the arms on the factors stratifyBy names, and it names none.`);
  }
  if (algorithm === 'minimization' && new Set(weights).size > 1) {
    throw new Error(`'${label}' allocates by minimization in the ratio ${ratio}: minimization balances equal arms, so `
      + 'drop allocationRatio, or allocate in stratified blocks (algorithm: block), which keep any ratio.');
  }
  return { algorithm, weights, size, factors, seedDigest: read('seedDigest') };
}

export function withoutCohort(gateway: PlanElement, allocation: Allocation): string {
  const factors = allocation.factors.map((factor) => `'${factor}'`).join(', ');
  const how = allocation.algorithm === 'minimization' ? `minimizes imbalance on ${factors}` : `deals its arms within each stratum of ${factors}`;
  return `'${gateway.name || gateway.id}' ${how}, so a participant's arm depends on the participants before it, which a `
    + 'session of one participant does not know. Run the cohort in the local runtime, which walks every participant in '
    + 'turn, or allocate in blocks or by alternation without stratifyBy, which a session deals by its participant number.';
}

/** 32 hex digits are 128 bits, too many seeds to try one by one against the digest the file shows. */
export const CONCEALED_SEED_LENGTH = 32;

export function withoutConcealedSeed(gateway: PlanElement, digest: string): string {
  return `'${gateway.name || gateway.id}' conceals its allocation: it draws from a seed the file shows only as `
    + `${digest.slice(0, 19)}…, and this run was not given it. The local runtime takes it as `
    + `\`--allocation-seed ${gateway.id}=<seed>\`; a browser session is never given it, since the link would carry it `
    + 'to whoever hands the link out.';
}

/** Each seed given is held against its gateway's `seedDigest` before the walk. */
export async function concealedSeeds(plan: Plan, given: Record<string, string>): Promise<Record<string, string>> {
  for (const gateway of Object.values(plan.elements)) {
    const digest = gateway.branching === 'random' ? gateway.extensions[0]?.attributes.seedDigest : undefined;
    if (typeof digest === 'string' && digest && given[gateway.id] === undefined) throw new Error(withoutConcealedSeed(gateway, digest));
  }
  for (const [id, seed] of Object.entries(given)) {
    const gateway = plan.elements[id];
    const label = gateway ? gateway.name || id : id;
    const registered = gateway?.branching === 'random' ? gateway.extensions[0]?.attributes.seedDigest : undefined;
    if (typeof registered !== 'string' || !registered) {
      throw new Error(`'${label}' is given a seed, but it is not a random gateway that conceals its allocation (no seedDigest).`);
    }
    if (seed.length < CONCEALED_SEED_LENGTH) {
      throw new Error(`The seed given for '${label}' has ${seed.length} characters: a concealed seed needs at least `
        + `${CONCEALED_SEED_LENGTH} (\`openssl rand -hex 16\`), or anyone could find it by trying seeds against its digest.`);
    }
    const digest = await digestOf(seed);
    if (digest !== registered) {
      throw new Error(`The seed given for '${label}' is not the one its seedDigest registers: its digest is `
        + `${digest.slice(0, 19)}…, the file's ${registered.slice(0, 19)}….`);
    }
  }
  return given;
}

/** A participant at a random gateway on one visit; `place` is its place before strata. */
export type Arrival = {
  gateway: PlanElement;
  allocation: Allocation;
  participant: number;
  visit: number;
  along: string;
  place: number;
  dealt: { levels: string[]; arm: number }[];
};

/** Each random gateway's allocation, checked as the walk starts, and what it has dealt. */
export class Allocator {
  readonly allocations = new Map<string, Allocation>();

  private readonly graph: Graph;
  private readonly oneInstance: boolean;
  private readonly seed: number | undefined;
  /** The seed each concealing gateway draws from in place of the run's. */
  private readonly concealed = new Map<string, string>();
  private readonly blocks = new Map<string, number[]>();
  /** Each sequence's deals so far, in order. */
  private readonly dealt = new Map<string, { levels: string[]; arm: number }[]>();

  /** `explores`: the host chooses every way (`Host.choose`) rather than drawing. */
  constructor(graph: Graph, options: WalkOptions, explores: boolean) {
    this.graph = graph;
    this.oneInstance = options.oneInstance ?? false;
    const seed = Number((options.seed === undefined ? graph.plan.study.seed : options.seed) ?? NaN);
    this.seed = Number.isInteger(seed) ? seed : undefined; // unseeded: the host's `random`, and a re-run replays the recorded decision instead
    // Each random gateway's allocation, read before the walk: one it cannot apply stops the run here.
    for (const gateway of Object.values(graph.elements)) {
      if (GATEWAY_TYPES.has(gateway.type) && gateway.branching === 'random') {
        const allocation = allocationOf(gateway, (graph.outgoing.get(gateway.id) ?? []).length);
        this.allocations.set(gateway.id, allocation);
        // Run unseeded on purpose (a simulation, an exploration), a concealed allocation draws at random; else it needs its seed.
        const given = options.concealed?.[gateway.id];
        if (given !== undefined) this.concealed.set(gateway.id, given);
        else if (allocation.seedDigest && options.seed !== null) {
          throw new Error(withoutConcealedSeed(gateway, allocation.seedDigest));
        }
        // Strata and minimization need the participants before this one, which a session of one participant does not walk.
        if (allocation.factors.length > 0 && this.oneInstance && !explores) {
          throw new Error(withoutCohort(gateway, allocation));
        }
      }
    }
  }

  /** Whether a session of one participant draws by its number: from a seed, or by alternation outside a loop, where the
   * number is its place. */
  get byNumber(): boolean {
    return [...this.allocations].some(([id, { algorithm }]) => (
      algorithm === 'alternation' ? !this.graph.inLoop(id) : this.seedOf(id) !== undefined));
  }

  private seedOf(gateway: string): number | string | undefined {
    return this.concealed.get(gateway) ?? this.seed;
  }

  arrive(gateway: PlanElement, thread: Thread): Arrival {
    const { id } = gateway;
    const visit = (thread.visits.get(id) ?? 0) + 1;
    thread.visits.set(id, visit);
    // Places go by arrival, so a participant excluded earlier takes none and blocks fill whole; a loop deals along one
    // participant's visits, and a session of one participant takes its number as its place.
    const visits = this.graph.inLoop(id);
    const along = visits ? `${id}#${thread.participant}` : `${id}@${visit}`;
    const dealt = this.dealt.get(along) ?? [];
    this.dealt.set(along, dealt);
    const place = visits ? visit : this.oneInstance ? thread.participant : dealt.length + 1;
    return { gateway, allocation: this.allocations.get(id)!, participant: thread.participant, visit, along, place, dealt };
  }

  /** `random` draws where the run has no seed. */
  deal(arrival: Arrival, levels: string[], random: () => number): { arm: number; place: number } {
    const { gateway: { id }, allocation, participant, visit, along, dealt } = arrival;
    const seed = this.seedOf(id);
    const u = (): number => (seed === undefined ? random() : draw(seed, id, participant, visit));
    let [sequence, n] = [along, arrival.place];
    if (levels.length > 0 && allocation.algorithm !== 'minimization') {
      // Within strata: the k-th participant of a stratum takes place k of the stratum's own sequence.
      n = dealt.filter((past) => past.levels.every((level, f) => level === levels[f])).length + 1;
      sequence = `${along}/${allocation.factors.map((factor, f) => `${factor}=${levels[f]}`).join(',')}`;
    }
    let arm: number;
    if (allocation.algorithm === 'block') {
      const block = Math.floor((n - 1) / allocation.size);
      const key = `${sequence}:${block}`;
      if (!this.blocks.has(key)) this.blocks.set(key, permutedBlock(seed, sequence, block, allocation.weights, allocation.size, random));
      arm = this.blocks.get(key)![(n - 1) % allocation.size];
    } else if (allocation.algorithm === 'alternation') {
      arm = alternated(n, allocation.weights);
    } else if (allocation.algorithm === 'minimization') {
      // How many before it, at its level of each factor, took each arm.
      const counts = levels.map((level, f) => allocation.weights.map((_weight, a) => dealt.filter((past) => past.levels[f] === level && past.arm === a).length));
      arm = minimized(counts, u());
    } else {
      arm = pick(u(), allocation.weights);
    }
    dealt.push({ levels, arm });
    return { arm, place: n };
  }
}
