/** `studyflow run --clock virtual`: whenever the walk is idle, jumps ahead to the earliest timer still waiting (WALK.md,
 * "Boundary events and timers"). */
export class VirtualClock {
  /** How far virtual time is ahead of the machine's, in ms: the sum of its jumps. */
  private offset = 0;
  /** Hand-offs in progress. */
  private busy = 0;
  private set = 0;
  private readonly pending: { due: number; order: number; at: string; ring: () => void }[] = [];
  private alarm: ReturnType<typeof setTimeout> | undefined;
  private checking = false;
  private stopped = false;
  private readonly base: () => number;
  private readonly jumped: (at: string, by: number) => void;

  /** `jumped` hears each jump: the timer it was for, and by how many ms. */
  constructor(base: () => number, jumped: (at: string, by: number) => void = () => undefined) {
    this.base = base;
    this.jumped = jumped;
  }

  /** Virtual time, in ms since the epoch. */
  now(): number {
    return this.base() + this.offset;
  }

  /** Once `signal` aborts, never resolves. */
  wait(ms: number, signal: AbortSignal, at: string): Promise<void> {
    return new Promise((resolve) => {
      if (signal.aborted || this.stopped) return;
      const timer = { due: this.now() + Math.max(0, ms), order: this.set += 1, at, ring: resolve };
      this.pending.push(timer);
      this.pending.sort((a, b) => a.due - b.due || a.order - b.order);
      signal.addEventListener('abort', () => {
        const index = this.pending.indexOf(timer);
        if (index >= 0) this.pending.splice(index, 1);
        this.arm();
      }, { once: true });
      this.arm();
      this.idle();
    });
  }

  /** A hand-off, during which the clock does not jump. */
  async during<T>(work: () => Promise<T>): Promise<T> {
    this.busy += 1;
    try {
      return await work();
    } finally {
      this.busy -= 1;
      this.idle();
    }
  }

  /** Nothing more runs out, and the process may exit. */
  stop(): void {
    this.stopped = true;
    this.pending.splice(0);
    if (this.alarm) clearTimeout(this.alarm);
    this.alarm = undefined;
  }

  /** The machine's clock still runs: the earliest timer runs out on time if no jump comes first. */
  private arm(): void {
    if (this.alarm) clearTimeout(this.alarm);
    this.alarm = undefined;
    if (this.stopped || this.pending.length === 0) return;
    this.alarm = setTimeout(() => this.ring(), Math.max(0, this.pending[0].due - this.now()));
  }

  private ring(): void {
    const now = this.now();
    while (this.pending.length > 0 && this.pending[0].due <= now) this.pending.shift()!.ring();
    this.arm();
    this.idle();
  }

  /** Two event-loop turns let what a settled answer or ring sets going (the next steps, the next hand-off) happen; then,
   * with no hand-off in progress, only a timer can move the walk. */
  private idle(): void {
    if (this.checking || this.stopped) return;
    this.checking = true;
    setImmediate(() => setImmediate(() => {
      this.checking = false;
      if (this.stopped || this.busy > 0 || this.pending.length === 0) return;
      const [first] = this.pending;
      const by = first.due - this.now();
      if (by > 0) {
        this.offset += by;
        this.jumped(first.at, by);
      }
      this.ring();
    }));
  }
}
