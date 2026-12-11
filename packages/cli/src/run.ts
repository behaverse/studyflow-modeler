import { existsSync, realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { embedStudyflowIntoPng, embedStudyflowIntoTiff, protocolDigest, replaceStudyflowInSvg } from '@core/document';
import { planChecks } from '@core/checks';
import { checkMaterials } from '@core/checks/materials';
import { executedText } from '@core/model/executed';
import type { StudyModel } from '@core/model/index';
import type { Metamodel } from '@core/model/metamodel';
import { materialReader } from '@cli/materials';
import { parseSource, readSource, sourceOf, studySource, tiffAbout, TOOL } from '@cli/studyfile';
import { runLocal, type LocalRun } from '@runtime-local/run';

/* `studyflow run`: hand the study to the runtime it declares; this CLI hosts `local` itself (packages/runtime-local). */

export type RunOptions = Pick<LocalRun, 'author' | 'repo' | 'dataOutsideHistory' | 'inputs' | 'from' | 'fresh' | 'concurrency' | 'quiet' | 'debug' | 'stepTimeout' | 'startTimeout'> & {
  runtime?: string;
  /** `real` (the default) or `virtual`. */
  clock?: string;
  runner?: string[];
  option?: string[];
  allocationSeed?: string[];
};

/** Where a folder this CLI ships can be: in the checkout (`checkout`, from the repo's root) when this is the bundle in
 * one, Homebrew's `libexec/<installed>` next to `bin/studyflow`, then beside the binary (the release tarball as
 * unpacked). The first that holds `marker`. */
function shipped(checkout: string, installed: string, marker: string): string | undefined {
  const candidates: string[] = [];
  if (import.meta.url.startsWith('file:')) candidates.push(fileURLToPath(new URL(`../../../${checkout}`, import.meta.url)));
  try {
    const binDir = path.dirname(realpathSync(process.execPath));
    candidates.push(path.join(binDir, '..', 'libexec', installed), path.join(binDir, installed));
  } catch { /* execPath is unreadable on some sandboxes; the other candidates still stand */ }
  return candidates.find((candidate) => existsSync(path.join(candidate, marker)));
}

/** What `run` takes from the process, which the entry reads once: what the local runtime does (`LocalRun`), and the
 * folder the installed plugins are in. */
export type Hosting = Pick<LocalRun, 'env' | 'cwd' | 'pid' | 'runs' | 'machine' | 'interrupted' | 'ask'> & { plugins: string };

/** The folders the local runtime looks for plugins in, and so for their runners: the shipped ones, the installed ones,
 * then each `STUDYFLOW_PLUGINS` directory. */
function pluginRoots({ env, plugins }: Hosting): string[] {
  const found = shipped('plugins', 'plugins', path.join('studyflow', 'SKILL.md'));
  return [...(found ? [found] : []), plugins, ...(env.STUDYFLOW_PLUGINS ?? '').split(path.delimiter).filter(Boolean)];
}

async function runLocally(input: string, source: Awaited<ReturnType<typeof readSource>>, model: StudyModel, metamodel: Metamodel, digest: string, options: RunOptions, hosting: Hosting): Promise<number> {
  // The run repository keeps the study as the original is named and spelled: YAML as the original's own text with the
  // run's state and records added, XML as XML, an image with the study inside.
  let respelled = false;
  const write = async (study: StudyModel, target: string, warn: (message: string) => void): Promise<void> => {
    if (source.container === 'text' && source.kind === 'yaml') {
      const kept = executedText(source.text, study);
      if (kept === undefined && !respelled) {
        respelled = true;
        warn(`the run's state and records could not be added to the text of ${path.basename(input)}, so ${path.basename(target)} is the study as the tools write it`);
      }
      return writeFile(target, kept ?? await studySource(study, 'yaml'), 'utf8');
    }
    if (source.container === 'text') return writeFile(target, await studySource(study, source.kind), 'utf8');
    const base = existsSync(target) ? target : input;
    if (source.container === 'svg') return writeFile(target, replaceStudyflowInSvg(await readFile(base, 'utf8'), await studySource(study, 'xml')));
    const bytes = new Uint8Array(await readFile(base));
    await writeFile(target, source.container === 'png'
      ? embedStudyflowIntoPng(bytes, await studySource(study, 'yaml'))
      : embedStudyflowIntoTiff(bytes, await studySource(study, 'yaml'), await tiffAbout(study)));
  };
  return runLocal({
    input,
    model,
    write,
    read: async (bytes) => (await parseSource(sourceOf(bytes, source.container), metamodel, { asWritten: true })).model,
    pluginRoots: pluginRoots(hosting),
    sdk: shipped('packages/runtime-local/python', 'sdk', 'runner.py'),
    digest,
    tool: TOOL,
    author: options.author,
    repo: options.repo,
    dataOutsideHistory: options.dataOutsideHistory,
    inputs: options.inputs,
    from: options.from,
    fresh: options.fresh,
    concurrency: options.concurrency,
    quiet: options.quiet,
    debug: options.debug,
    stepTimeout: options.stepTimeout,
    startTimeout: options.startTimeout,
    clock: options.clock === 'virtual' ? 'virtual' : 'real',
    runners: options.runner,
    options: options.option,
    allocationSeeds: options.allocationSeed,
    env: hosting.env,
    cwd: hosting.cwd,
    pid: hosting.pid,
    runs: hosting.runs,
    machine: hosting.machine,
    interrupted: hosting.interrupted,
    ask: hosting.ask,
  });
}

/** Runs the study in `input` and returns the process's exit code: 0 for a run that ended well. */
export async function run(input: string, options: RunOptions, metamodel: Metamodel, hosting: Hosting): Promise<number> {
  const source = await readSource(input);
  const { model } = await parseSource(source, metamodel);

  // No list of runtimes here: a plugin may add one to `RuntimeEnum`, and one this CLI cannot run is refused below.
  const runtime = options.runtime ?? model.runtime();

  if (options.clock !== undefined && options.clock !== 'real' && options.clock !== 'virtual') {
    throw new Error(`--clock is real or virtual, not ${options.clock}`);
  }

  if (runtime === 'local') {
    // The checks `studyflow validate` applies to the plan, and the content of what it registers (a trial list that
    // changed); an error among them keeps the study from starting.
    const issues = [...planChecks(model), ...(await checkMaterials(model, materialReader(input))).issues];
    for (const { severity, message } of issues) (severity === 'error' ? console.error : console.warn)(`${severity}: ${message}`);
    if (issues.some((issue) => issue.severity === 'error')) return 1;
    const { model: written } = await parseSource(source, metamodel, { asWritten: true });
    return runLocally(input, source, written, metamodel, await protocolDigest(model), options, hosting);
  }

  if (runtime === 'browser') {
    throw new Error(
      'This study declares the browser runtime (participant-facing). Run it in the web runner: '
      + 'upload the file at <site>/run/, or in a repo checkout `npm run dev` and open http://localhost:5173/run/. '
      + 'To force the analysis half locally instead: `studyflow run --runtime local <file>`.',
    );
  }

  throw new Error(
    `The ${runtime} runtime is not wired up in this CLI yet — `
    + 'run it with `--runtime local` to execute on this machine instead.',
  );
}
