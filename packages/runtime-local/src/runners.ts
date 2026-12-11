import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { accessSync, constants, existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';

import { HandoffError, PROTOCOL, type Asker, type Conversation, type Handback, type Message, type Talk } from '@core/engine';
import { parsePluginManifest } from '@core/notation/plugin';
import type { RunLog } from '@runtime-local/log';

/** A command line as a shell would split it: quotes group, a backslash escapes. */
export function shellWords(command: string): string[] {
  const words: string[] = [];
  let word = '';
  let quote = '';
  let open = false; // a word has begun, even an empty quoted one
  for (let i = 0; i < command.length; i += 1) {
    const char = command[i];
    if (quote) {
      if (char === quote) quote = '';
      else if (char === '\\' && quote === '"' && i + 1 < command.length) word += command[i += 1];
      else word += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      open = true;
    } else if (char === '\\' && i + 1 < command.length) {
      word += command[i += 1];
      open = true;
    } else if (/\s/.test(char)) {
      if (open) words.push(word);
      word = '';
      open = false;
    } else {
      word += char;
      open = true;
    }
  }
  if (open) words.push(word);
  return words;
}

/** A word a shell reads back as it is. */
function shellQuote(word: string): string {
  return /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'"'"'`)}'`;
}

/**
 * Every plugin folder (one with a `SKILL.md`) under each of `roots`, in their order: the caller names the shipped plugins'
 * (the checkout's `plugins/`, or `libexec/plugins` as installed), then those installed with `studyflow plugin add`
 * (`$STUDYFLOW_HOME/plugins`), then each `STUDYFLOW_PLUGINS` directory. A name found twice is the first one's.
 */
export function pluginDirs(roots: string[]): string[] {
  const found = new Map<string, string>();
  for (const root of roots) {
    if (!existsSync(root)) continue;
    for (const name of readdirSync(root).sort()) {
      if (!found.has(name) && existsSync(path.join(root, name, 'SKILL.md'))) found.set(name, path.join(root, name));
    }
  }
  return [...found.values()].sort();
}

export type RunnerCommand = { command: string; cwd?: string };

/**
 * Partial runners in reach, by name, each claiming its own elements: every plugin under `roots` whose `SKILL.md` declares
 * a `runtimes.local` command (run in the plugin's folder), a `studyflow-<name>` on `env`'s PATH, then its
 * `STUDYFLOW_<NAME>_PY` overrides. The study's `dependencies` join every uv script's environment (`uv run --with`);
 * anything else brings its own.
 */
export function discoverRunners(roots: string[], dependencies: string[], env: NodeJS.ProcessEnv): Map<string, RunnerCommand> {
  const withs = dependencies.map((dependency) => ` --with ${shellQuote(dependency)}`).join('');
  const found = new Map<string, RunnerCommand>();
  for (const folder of pluginDirs(roots)) {
    let command = parsePluginManifest(readFileSync(path.join(folder, 'SKILL.md'), 'utf8')).runtimes?.local;
    if (!command) continue; // a vocabulary alone, or nothing for this runtime
    if (withs && command.startsWith('uv run')) command = `uv run${withs}${command.slice('uv run'.length)}`;
    found.set(path.basename(folder).toLowerCase(), { command, cwd: folder });
  }
  for (const directory of (env.PATH ?? '').split(path.delimiter)) {
    let entries: string[];
    try {
      entries = readdirSync(directory || '.');
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.startsWith('studyflow-') || entry.includes('.')) continue;
      const name = entry.slice('studyflow-'.length).toLowerCase();
      try {
        accessSync(path.join(directory, entry), constants.X_OK);
      } catch {
        continue;
      }
      if (!['run', 'run-local', 'prov'].includes(name)) found.set(name, { command: shellQuote(path.join(directory, entry)) });
    }
  }
  for (const [key, value] of Object.entries(env)) {
    const matched = /^STUDYFLOW_([A-Z0-9_]+)_PY$/.exec(key);
    const name = matched?.[1].toLowerCase().replaceAll('_', '-');
    if (name && value && !['run', 'run-local', 'prov'].includes(name)) found.set(name, { command: `uv run${withs} --script ${shellQuote(value)}` });
  }
  return found;
}

export type Claims = { elements: string[]; live: boolean };

/** How long a runner told to `cancel` a hand-off has to answer before its process is ended. A runner answers at once,
 * letting work that cannot stop midway finish behind the answer (CONTRACT.md), and one running work it cannot leave (a
 * study's own code) is ended either way. The second is a margin over the quarter of a second the shipped runners take,
 * for a walk busy committing a step. */
const CANCEL_MS = 1000;

/** How long a runner asked to shut down, or ended, has to let go of what it holds (a robot to fold, a window to close)
 * before its process is ended, or killed. */
const GRACE_MS = 2000;

/** Seconds a runner has to answer `initialize` (`--start-timeout`): long, since a first `uv run` installs the runner's
 * packages before it can answer. */
const START_TIMEOUT = 600;

type Process = ChildProcessByStdio<Writable, Readable, null>;

/** A JSON-RPC 2.0 message, one a line. */
type Rpc = { id?: string | number; method?: string; params?: Record<string, any>; result?: any; error?: { code?: number; message?: string; data?: unknown } };

/** The error a runner answered a request with. */
class Refused extends Error {
  readonly data: unknown;

  constructor(message: string, data?: unknown) {
    super(message);
    this.data = data;
  }
}

/**
 * A partial runner: one process for the whole run, spoken to in JSON-RPC 2.0 on its stdin and stdout, one message a
 * line (CONTRACT.md, beside this folder, is the contract). `initialize` names the plan and the run and is answered with
 * the elements it takes; `execute` hands it one, and is answered with what it hands back; `message` and `cancel` reach
 * a hand-off while it runs; `shutdown` ends it. The runner sends `message` along a flow of the element it runs, `log`
 * for the run log, and asks `prompt` of the person at the walk's terminal. Its stderr stays on the terminal.
 */
export class PartialRunner {
  readonly name: string;
  readonly argv: string[];
  private readonly cwd: string | undefined;
  private readonly dir: string;
  private readonly log: RunLog;
  /** Seconds a hand-off may take before it is stopped (`--step-timeout`). */
  private readonly timeout: number | undefined;
  /** Seconds it has to answer `initialize` (`--start-timeout`). */
  private readonly startTimeout: number;
  /** The runner SDK's folder, put first on its `PYTHONPATH`: where a runner written in Python imports `runner` from. */
  private readonly local: string | undefined;
  /** The environment its process starts with, and the id of the walk's own process, which it is told. */
  private readonly env: NodeJS.ProcessEnv;
  private readonly pid: number;
  /** Asks the person running the study a question; none when there is no terminal to ask at. */
  private readonly ask: ((question: string) => Promise<string>) | undefined;
  private child: Process | undefined;
  private asked = 0;
  private readonly waiting = new Map<string, { resolve(result: any): void; reject(error: Error): void }>();
  /** The hand-offs that exchange messages while they run, by the id of their `execute` request: two instances of a
   * pool may run one element at once. */
  private readonly talks = new Map<string, Talk>();
  private prompting: Promise<unknown> = Promise.resolve();

  constructor(name: string, { command, cwd }: RunnerCommand, repo: string, log: RunLog, options: { timeout?: number; startTimeout?: number; local?: string; env: NodeJS.ProcessEnv; pid: number; ask?: (question: string) => Promise<string> }) {
    this.name = name;
    this.argv = shellWords(command);
    this.cwd = cwd;
    this.dir = repo;
    this.log = log;
    this.timeout = options.timeout;
    this.startTimeout = options.startTimeout ?? START_TIMEOUT;
    this.local = options.local;
    this.env = options.env;
    this.pid = options.pid;
    this.ask = options.ask;
  }

  /** Starts it, and asks which elements it will run; undefined when its command is not on this machine, so it
   * claims none. */
  async claims(): Promise<Claims | undefined> {
    let answer: Record<string, any>;
    try {
      answer = await this.open();
    } catch (error) {
      if ((error as { code?: unknown }).code === 'ENOENT') return undefined;
      void this.shutdown();
      // A runner that refused says what it lacks to run this study; any other failure means it never answered.
      if (error instanceof Refused) throw new Error(`the ${this.name} runner cannot run this study: ${error.message}`);
      throw new Error(`the ${this.name} runner did not answer initialize (${(error as Error).message}): this walk speaks hand-off protocol ${PROTOCOL}`);
    }
    if (answer?.protocol !== PROTOCOL) {
      void this.shutdown();
      throw new Error(`${this.name} speaks hand-off protocol ${answer?.protocol}; this walk speaks ${PROTOCOL}`);
    }
    return { elements: answer.elements ?? [], live: answer.live ?? true };
  }

  /** The process, started and told the plan and the run; one that does not answer in time is given up on. */
  private open(): Promise<Record<string, any>> {
    const cache = path.join(this.dir, '.cache');
    // The walk's own pid, so whatever a runner leaves running for the study can follow the walk; unbuffered, so a
    // Python runner's lines come as it writes them; and the SDK ahead of whatever else its PYTHONPATH names.
    const pythonPath = [this.local, this.env.PYTHONPATH].filter(Boolean).join(path.delimiter);
    const child = this.child = spawn(this.argv[0], this.argv.slice(1), {
      cwd: this.cwd,
      env: { ...this.env, STUDYFLOW_RUN_PID: String(this.pid), PYTHONUNBUFFERED: '1', ...(pythonPath ? { PYTHONPATH: pythonPath } : {}) },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    const ended = (error: Error): void => {
      if (this.child === child) this.child = undefined;
      for (const [id, asked] of [...this.waiting]) {
        this.waiting.delete(id);
        asked.reject(error);
      }
    };
    child.on('error', ended);
    child.on('close', (code) => ended(new Error(`its process ended${code ? ` with code ${code}` : ''}`)));
    child.stdin.on('error', () => undefined); // a runner that is gone: its `close` says so
    createInterface({ input: child.stdout }).on('line', (line) => this.heard(line));
    const answered = this.request('initialize', { protocol: PROTOCOL, plan: path.join(cache, 'plan.json'), run: { dir: this.dir, cache } });
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer within ${this.startTimeout}s, the --start-timeout`)), this.startTimeout * 1000);
    });
    return Promise.race([answered, late]).finally(() => clearTimeout(timer));
  }

  private write(message: Rpc): void {
    this.child?.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  }

  private request(method: string, params: Record<string, unknown>, id = this.nextId()): Promise<any> {
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.write({ id, method, params });
    });
  }

  private nextId(): string {
    return `w${this.asked += 1}`;
  }

  /** One line from the runner: an answer, a message along a flow, a line for the log, a question for the person. */
  private heard(line: string): void {
    let message: Rpc | undefined;
    try {
      message = JSON.parse(line);
    } catch { /* not the protocol: a line something under the runner printed */ }
    if (!message || typeof message !== 'object' || (message.method === undefined && message.id === undefined)) {
      if (line.trim()) this.log.event('runner.stdout', `    ${line.trimEnd()}`);
      return;
    }
    const { id, method, params = {} } = message;
    if (method === undefined) {
      const asked = this.waiting.get(String(id));
      this.waiting.delete(String(id));
      if (message.error) asked?.reject(new Refused(message.error.message ?? 'it failed', message.error.data));
      else asked?.resolve(message.result);
    } else if (method === 'log') {
      this.log.event('runner.stdout', `    ${String(params.text ?? '').trimEnd()}`);
    } else if (method === 'message') {
      const talk = this.talks.get(String(params.handoff));
      if (talk) talk.send({ flow: params.flow, content: params.content, id: params.id, inReplyTo: params.inReplyTo });
      else this.log.event('message.misrouted', `    ✉ the ${this.name} runner sent a message for ${params.element}, which exchanges none now`, { level: 'warning' });
    } else if (method === 'prompt') {
      const answer = this.prompting = this.prompting.then(() => this.prompt(String(params.text ?? ''), String(params.default ?? '')));
      void answer.then((result) => this.write({ id, result }));
    } else if (id !== undefined) {
      this.write({ id, error: { code: -32601, message: `the walk has no method ${method}` } });
    }
  }

  /** A question for the person running the study, one at a time; the default when there is no terminal to ask at. */
  private async prompt(text: string, fallback: string): Promise<string> {
    return (await this.ask?.(text)) || fallback;
  }

  /** One hand-off. While it runs, each message the runner sends goes along the flow it names, and each message along
   * a flow into the element is passed on as it arrives. A hand-off that is stopped (a timer at a boundary event, or
   * `--step-timeout`) is told `cancel`; a runner that does not answer in time is ended, and started again for the
   * next hand-off. */
  async element(id: string, values: Record<string, unknown>, { attributes, message, conversation, asker, talk, signal }: { attributes?: Record<string, unknown>; message?: Message; conversation?: Conversation; asker?: Asker; talk?: Talk; signal?: AbortSignal } = {}): Promise<Handback> {
    if (!this.child) await this.open();
    const child = this.child!;
    // The hand-off's name in every message about it, both ways: its `execute` request's id.
    const handoff = this.nextId();
    let over = false;
    let finish = (): void => undefined;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    if (talk) {
      this.talks.set(handoff, talk);
      void (async () => {
        while (!over) {
          for (const due of talk.take()) this.write({ method: 'message', params: { element: id, handoff, message: due } });
          await Promise.race([talk.arrived(), finished]);
        }
      })();
    }
    let stopped: string | undefined;
    let grace: NodeJS.Timeout | undefined;
    const cancel = (why: string): void => {
      if (stopped) return;
      stopped = why;
      this.write({ method: 'cancel', params: { element: id, handoff } });
      grace = setTimeout(() => end(child), CANCEL_MS);
    };
    const timer = this.timeout ? setTimeout(() => cancel(`took longer than ${this.timeout}s, and was stopped`), this.timeout * 1000) : undefined;
    const aborted = (): void => cancel('was stopped');
    signal?.addEventListener('abort', aborted);
    try {
      return await this.request('execute', { element: id, values, attributes: attributes ?? {}, ...(message ? { message } : {}), ...(conversation ? { conversation } : {}), ...(asker ? { asker } : {}) }, handoff);
    } catch (error) {
      // The values it had bound before it failed come back with the failure.
      const partial = error instanceof Refused && error.data && typeof error.data === 'object' ? error.data as Handback : undefined;
      throw new HandoffError(`${this.name}: ${stopped ? `${id} ${stopped}` : (error as Error).message}`, partial);
    } finally {
      clearTimeout(timer);
      clearTimeout(grace);
      signal?.removeEventListener('abort', aborted);
      over = true;
      finish();
      this.talks.delete(handoff);
    }
  }

  /** The run is over: the runner is told, and ended if it stays. */
  async shutdown(): Promise<void> {
    const { child } = this;
    if (!child) return;
    const closed = new Promise<void>((resolve) => { child.once('close', () => resolve()); });
    this.request('shutdown', {}).catch(() => undefined);
    const grace = setTimeout(() => end(child), GRACE_MS);
    await closed;
    clearTimeout(grace);
  }
}

/** Ends a runner's process: asked first, so a command that wraps it (`uv run`) passes the signal on. */
function end(child: Process): void {
  child.kill('SIGTERM');
  const last = setTimeout(() => child.kill('SIGKILL'), GRACE_MS);
  child.once('close', () => clearTimeout(last));
}
