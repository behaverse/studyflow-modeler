/**
 * Token simulation: dry runs of the study (core's walk, the engine every runtime hosts, executing nothing), each
 * shown as tokens gliding along the flows it takes. A token is one pool's walk, so a simulation shows what a run
 * does: it waits where a run waits for a message, and it stops where a run would stop.
 *
 * It plays like a transport: paused, the clock stands still (no token moves, no run starts); a step plays on until
 * the next token reaches an element, and pauses again.
 */

import { BPMN } from '@core/constants';
import { MACHINE, Walk, dryHost, planOf, type Plan } from '@core/engine';
import { isBpmnSubtypeOf } from '@core/notation';
import type { Canvas } from '@modeler/editor/port';
import type { Point, Study } from '@canvas/index.ts';
import { computeSegLengths, dedupePoints, samplePolyline, smootherstep, tokenAnchor } from '@modeler/simulation/polyline';

export interface SimulationHost {
  /** The study the tokens walk. */
  study: Pick<Study, 'get' | 'model' | 'on'>;
  /** The canvas they are drawn on, which also says whether the view shows them. */
  canvas: Pick<Canvas, 'layer' | 'draws' | 'scope' | 'on'>;
}

const TOKEN_RADIUS = 8;
const TOKEN_SPEED = 200;
const ACTIVITY_PAUSE_MS = 500;
const SPAWN_INTERVAL_MS = 1000;
const MAX_BOUNCING_PER_ELEMENT = 5;
/** How long a step may play before it gives up waiting for a token to arrive (a walk that waits on another). */
const STEP_LIMIT_MS = 4000;

/** A token's outline, drawn around its centre; each shape's box is centred on it. */
type Shape = (x: number, y: number) => string;

const at2 = (value: number): number => Math.round(value * 100) / 100;

/** A polygon, its corners given as offsets from the token's centre. */
const polygon = (corners: [number, number][]): Shape => (x, y) =>
  `M${corners.map(([dx, dy]) => `${at2(x + dx)} ${at2(y + dy)}`).join('L')}Z`;

const circle: Shape = (x, y) =>
  `M${at2(x - TOKEN_RADIUS)} ${at2(y)}a${TOKEN_RADIUS} ${TOKEN_RADIUS} 0 1 0 ${2 * TOKEN_RADIUS} 0a${TOKEN_RADIUS} ${TOKEN_RADIUS} 0 1 0 ${-2 * TOKEN_RADIUS} 0Z`;
const square = polygon([[-7, -7], [7, -7], [7, 7], [-7, 7]]);
const triangle = polygon([[0, -8.5], [9.5, 8.5], [-9.5, 8.5]]);
const diamond = polygon([[0, -9.5], [9.5, 0], [0, 9.5], [-9.5, 0]]);
/** Five points, nudged down 0.9 so its box is centred like the others'. */
const star = polygon(Array.from({ length: 10 }, (_, i): [number, number] => {
  const r = i % 2 === 0 ? 9.5 : 4;
  const angle = -Math.PI / 2 + (i * Math.PI) / 5;
  return [at2(r * Math.cos(angle)), at2(0.9 + r * Math.sin(angle))];
}));

/** What a run's tokens wear: a colour and a shape together, so two runs on screen differ in both, and one who cannot
 * tell the colours apart still tells the shapes. */
const TOKEN_LOOKS: { color: string; shape: Shape }[] = [
  { color: '#e040fb', shape: circle },
  { color: '#00bcd4', shape: square },
  { color: '#ff9800', shape: triangle },
  { color: '#4caf50', shape: diamond },
  { color: '#2196f3', shape: star },
];

const TOKEN_LAYER = 'token-simulation';
const TOKEN_LAYER_INDEX = 1000;

/** One pool's token in one dry run. */
interface Token {
  svg: SVGPathElement;
  shape: Shape;
  cx: number;
  cy: number;
  /** The path it is gliding along, and how far it has come. */
  path: Point[];
  segLengths: number[];
  totalDist: number;
  travelled: number;
  pauseRemaining: number;
  /** The node or flow it is on: decides whether it is on screen in the current drill-down scope. */
  at: string;
  hidden: boolean;
  bouncing: boolean;
  done: boolean;
  /** Settles the move the walk is waiting for. */
  arrive?: () => void;
  stop?: (reason: Error) => void;
}

/** One dry run: a walk, and a token for each pool it walks. */
interface Run {
  look: (typeof TOKEN_LOOKS)[number];
  tokens: Map<string, Token>;
  /** Its walk has ended, or the simulation stopped it. */
  over: boolean;
}

const STOPPED = new Error('the simulation stopped');

export default class TokenSimulator {
  private host: SimulationHost;
  private active = false;
  private runs: Run[] = [];
  private frame: number | null = null;
  private spawning: number | null = null;
  private layer: SVGGElement | null = null;
  private looks = 0;
  private lastTimestamp = 0;
  private plan: Plan | undefined;
  private paused = false;
  /** Playing one step: the clock runs until a token arrives somewhere, then stops again. */
  private stepping = false;
  private stepPlayed = 0;
  private arrived = false;

  /** Who hears the simulation start, stop, pause and resume. */
  private readonly listeners = new Set<() => void>();
  private readonly stopHearing: (() => void)[];

  constructor(host: SimulationHost) {
    this.host = host;
    this.stopHearing = [
      host.canvas.on('scope', this.handleScope),
      // Another document on the canvas: a load, an undo or a redo.
      host.study.on('change', ({ cause }) => { if (cause !== 'edit') this.handleImport(); }),
    ];
  }

  dispose(): void {
    this.stop();
    for (const stop of this.stopHearing) stop();
    this.listeners.clear();
  }

  /** Hear the simulation start, stop, pause and resume; answers what stops the hearing. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  isActive(): boolean {
    return this.active;
  }

  isPaused(): boolean {
    return this.active && this.paused;
  }

  toggle(): void {
    if (this.active) this.stop();
    else this.start();
  }

  start(): void {
    if (this.active) return;
    this.active = true;
    this.paused = this.stepping = false;
    this.ensureKeyframes();
    this.layer = this.host.canvas.layer(TOKEN_LAYER, TOKEN_LAYER_INDEX);
    this.readPlan();
    this.spawnRun();
    this.runClock(true);
    this.announce();
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.paused = this.stepping = false;
    this.haltClock();
    this.clearRuns();
    this.announce();
  }

  /** Holds every token where it is, and starts no run, until `resume` or `step`. */
  pause(): void {
    if (!this.active || this.paused) return;
    this.paused = true;
    this.stepping = false;
    this.haltClock();
    this.announce();
  }

  resume(): void {
    if (!this.active || !this.paused) return;
    this.paused = this.stepping = false;
    this.runClock(true);
    this.announce();
  }

  /** From a pause: plays until the next token reaches an element (a new run's first, when none is under way). */
  step(): void {
    if (!this.active || !this.paused || this.stepping) return;
    const underWay = this.tokens().some((token) => !token.done && !token.bouncing);
    this.stepping = true;
    this.stepPlayed = 0;
    this.arrived = false;
    if (!underWay) this.spawnRun();
    this.runClock(false);
  }

  /** The clock: the frame that moves the tokens and, unless stepping, the interval that starts new runs. */
  private runClock(spawn: boolean): void {
    this.layer?.classList.remove('studyflow-simulation-paused');
    if (spawn && !this.spawning) {
      this.spawning = window.setInterval(() => {
        if (this.tokens().filter((token) => !token.done && !token.hidden && !token.bouncing).length < TOKEN_LOOKS.length) this.spawnRun();
      }, SPAWN_INTERVAL_MS);
    }
    this.lastTimestamp = performance.now();
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  private haltClock(): void {
    if (this.spawning) clearInterval(this.spawning);
    if (this.frame) cancelAnimationFrame(this.frame);
    this.spawning = this.frame = null;
    // What CSS animates (a bounce, a pop) holds still with the rest.
    if (this.active) this.layer?.classList.add('studyflow-simulation-paused');
  }

  private announce(): void {
    for (const listener of [...this.listeners]) listener();
  }

  /** A new document: every token refers to elements that are gone, so start over. */
  private handleImport = (): void => {
    if (!this.active) return;
    this.layer = this.host.canvas.layer(TOKEN_LAYER, TOKEN_LAYER_INDEX);
    this.clearRuns();
    this.readPlan();
    this.spawnRun();
  };

  /** A drill-down: tokens keep walking (the coordinate space is shared) and only their visibility changes; the next
   * runs start where the view is. */
  private handleScope = (): void => {
    if (!this.active) return;
    for (const token of this.tokens()) this.syncVisibility(token);
    if (!this.paused) this.spawnRun();
  };

  /** The plan of the study as it stands; a study with nothing to walk has no tokens. */
  private readPlan(): void {
    try {
      this.plan = planOf(this.host.study.model);
    } catch {
      this.plan = undefined;
    }
  }

  private tokens(): Token[] {
    return this.runs.flatMap((run) => [...run.tokens.values()]);
  }

  private clearRuns(): void {
    for (const run of this.runs) {
      run.over = true;
      for (const token of run.tokens.values()) {
        token.done = true;
        token.svg.remove();
        token.stop?.(STOPPED);
      }
    }
    this.runs = [];
  }

  /** One more dry run, from the start of what is on screen: the study's pools, or the container drilled into. */
  private spawnRun(): void {
    if (!this.plan) return;
    const { scope } = this.host.canvas;
    const plan = scope && this.plan.elements[scope] ? { ...this.plan, processes: [scope] } : this.plan;
    const run: Run = { look: TOKEN_LOOKS[this.looks++ % TOKEN_LOOKS.length], tokens: new Map(), over: false };
    let walk: Walk;
    try {
      // Unseeded: each run is another participant, so the tokens spread over what a random gateway may draw.
      walk = new Walk(plan, dryHost(plan, MACHINE, {
        moved: (to, along, pool) => this.move(run, pool, to, along),
        passed: (id) => this.passed(run, plan, id),
      }), { seed: null, state: structuredClone(this.host.study.model.study.state ?? {}) });
    } catch {
      return; // a study the walk refuses before its first step
    }
    this.runs.push(run);
    // A pool's token that reached no end event stands where its walk stopped: a dead end, or where the run failed.
    const settle = (): void => {
      if (run.over) return;
      run.over = true;
      for (const token of run.tokens.values()) if (!token.done) this.bounce(token);
    };
    walk.run().then(settle, settle);
  }

  /** A pool's token moves into `to`: gliding along the flow it took, else straight there. The walk waits for it. */
  private move(run: Run, pool: string, to: string, along: string | undefined): Promise<void> {
    if (run.over) return Promise.reject(STOPPED);
    const target = this.host.study.get(to);
    if (!target?.bounds) return Promise.resolve();
    const anchor = tokenAnchor(target);
    let token = run.tokens.get(pool);
    // A pool's next instance takes a token of its own: the last one's may still be popping at its end event.
    if (!token || token.done) {
      token = this.createToken(run.look, anchor, to);
      run.tokens.set(pool, token);
      this.arrived = true;
      return Promise.resolve();
    }
    const waypoints = along === undefined ? [] : this.host.study.get(along)?.waypoints ?? [];
    const path = dedupePoints([{ x: token.cx, y: token.cy }, ...waypoints.map(({ x, y }) => ({ x, y })), anchor]);
    const { segLengths, totalDist } = computeSegLengths(path);
    Object.assign(token, { path, segLengths, totalDist, travelled: 0, at: along ?? to });
    // An activity takes a moment; an expanded container is walked through, so the token does not rest on it.
    const pause = isBpmnSubtypeOf(target.type, BPMN.Activity) && !target.expanded ? ACTIVITY_PAUSE_MS : 0;
    const current = token;
    return new Promise((resolve, reject) => {
      current.stop = reject;
      current.arrive = () => {
        current.at = to;
        current.pauseRemaining = pause;
        current.arrive = resolve;
        if (pause === 0) this.settle(current);
      };
      if (totalDist === 0) current.arrive();
    });
  }

  /** The walk leaves an element: at an end event of what is walked (not a sub-process's own), the pool's token pops. */
  private passed(run: Run, plan: Plan, id: string): void {
    const element = plan.elements[id];
    if (element?.type !== 'endEvent' || !plan.processes.includes(element.parent ?? '')) return;
    const token = [...run.tokens.values()].find((candidate) => candidate.at === id && !candidate.done);
    if (token) this.pop(token);
  }

  private settle(token: Token): void {
    const arrive = token.arrive;
    token.arrive = token.stop = undefined;
    arrive?.();
  }

  private tick = (timestamp: number): void => {
    this.frame = null;
    if (!this.active) return;
    const dt = Math.min((timestamp - this.lastTimestamp) / 1000, 0.1);
    this.lastTimestamp = timestamp;
    for (const token of this.tokens()) {
      this.syncVisibility(token);
      if (token.bouncing || token.done) continue;
      if (token.pauseRemaining > 0) {
        token.pauseRemaining -= dt * 1000;
        if (token.pauseRemaining <= 0) this.settle(token);
      } else if (token.totalDist > 0) {
        token.travelled += TOKEN_SPEED * dt;
        const progress = smootherstep(Math.min(token.travelled / token.totalDist, 1));
        const point = samplePolyline(token.path, token.segLengths, progress * token.totalDist);
        this.place(token, point.x, point.y);
        if (progress >= 1) {
          token.totalDist = 0;
          this.arrived = true;
          token.arrive?.();
        }
      }
    }
    for (const run of this.runs) for (const [pool, token] of run.tokens) if (token.done) run.tokens.delete(pool);
    this.runs = this.runs.filter((run) => run.tokens.size > 0 || !run.over);
    if (this.stepping) {
      this.stepPlayed += dt * 1000;
      if (this.arrived || this.stepPlayed >= STEP_LIMIT_MS) {
        this.stepping = false;
        this.haltClock();
        return;
      }
    }
    this.frame = requestAnimationFrame(this.tick);
  };

  /** The `studyflow-simulation-token` class is the selector e2e tests count tokens by. */
  private createToken(look: Run['look'], at: Point, element: string): Token {
    const svg = this.layer!.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.setAttribute('class', 'studyflow-simulation-token');
    svg.style.fill = look.color;
    this.layer!.appendChild(svg);
    const token: Token = {
      svg, shape: look.shape, cx: at.x, cy: at.y, path: [], segLengths: [], totalDist: 0, travelled: 0,
      pauseRemaining: 0, at: element, hidden: false, bouncing: false, done: false,
    };
    this.place(token, at.x, at.y);
    this.syncVisibility(token);
    return token;
  }

  private place(token: Token, x: number, y: number): void {
    token.cx = x;
    token.cy = y;
    token.svg.setAttribute('d', token.shape(x, y));
  }

  private syncVisibility(token: Token): void {
    const hidden = !this.host.canvas.draws(token.at);
    if (hidden === token.hidden) return;
    token.hidden = hidden;
    token.svg.style.display = hidden ? 'none' : '';
  }

  private pop(token: Token): void {
    token.svg.style.transformOrigin = `${token.cx}px ${token.cy}px`;
    token.svg.style.animation = 'token-pop 0.35s ease-out forwards';
    token.done = true;
    setTimeout(() => token.svg.remove(), 380);
  }

  private fadeOut(token: Token): void {
    token.svg.style.transition = 'opacity 0.4s';
    token.svg.style.opacity = '0';
    token.done = true;
    setTimeout(() => token.svg.remove(), 450);
  }

  /** Where a walk stopped short of an end event, its token stays, bouncing; only so many stand on one element. */
  private bounce(token: Token): void {
    const here = this.tokens().filter((other) => other.bouncing && other.at === token.at);
    if (here.length >= MAX_BOUNCING_PER_ELEMENT) this.fadeOut(here[0]);
    const element = this.host.study.get(token.at);
    if (element?.bounds) {
      const anchor = tokenAnchor(element);
      this.place(token, anchor.x + (here.length - (MAX_BOUNCING_PER_ELEMENT - 1) / 2) * TOKEN_RADIUS * 2.5, anchor.y);
    }
    token.bouncing = true;
    token.svg.style.transformOrigin = `${token.cx}px ${token.cy}px`;
    token.svg.style.animation = 'token-bounce 0.5s ease-in-out infinite alternate';
  }

  private ensureKeyframes(): void {
    if (document.getElementById('token-bounce-keyframes')) return;
    const style = document.createElement('style');
    style.id = 'token-bounce-keyframes';
    style.textContent = `
    @keyframes token-bounce {
      0%   { transform: translateY(0); }
      100% { transform: translateY(-8px); }
    }
    @keyframes token-pop {
      0%   { transform: scale(1); opacity: 1; }
      40%  { transform: scale(1.8); opacity: 0.8; }
      100% { transform: scale(2.5); opacity: 0; }
    }
    .studyflow-simulation-paused .studyflow-simulation-token { animation-play-state: paused; }
  `;
    document.head.appendChild(style);
  }
}
