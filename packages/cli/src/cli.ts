import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';

import { Command, InvalidArgumentError } from 'commander';

import { convert } from '@cli/convert';
import { validate } from '@cli/validate';
import { info } from '@cli/info';
import { mcp } from '@cli/mcp';
import { ocel, prov } from '@cli/exports';
import { crate } from '@cli/crate';
import { homeOf } from '@cli/home';
import { shipped } from '@cli/shipped';
import { addPlugin, installedSchemas, installedPlugins, removePlugin } from '@cli/plugins';
import { MACHINE } from '@core/engine/machine';
import { loadAllSchemas } from '@core/notation/loader';
import { ui } from '@desktop/ui';
import { chromium } from '@desktop/window';
import type { RunOptions } from '@cli/run';

/* The one place the CLI reads its environment; each command is handed what it needs. */
const home = homeOf(process.env, homedir());

const program = new Command();

program
  .name('studyflow')
  .description('Convert, check, run, edit and export a study.')
  .version(import.meta.env?.APP_VERSION ?? 'dev');

/** Built by the command that needs it, over the shipped schemas and the installed plugins'. */
const metamodel = () => loadAllSchemas(installedPlugins(home.plugins).flatMap((plugin) => plugin.schemas));

const positive = (what: string) => (value: string): number => {
  const n = Number(value);
  if (!(n > 0)) throw new InvalidArgumentError(`${what} is a number above zero`);
  return n;
};

program
  .command('convert')
  .description('Convert between .studyflow YAML, BPMN XML, .studyflow.png, .studyflow.svg and .studyflow.tif (extract, re-embed, re-encode, or render).')
  .argument('<input>', 'source file: .studyflow(.yaml), .bpmn/.xml, .studyflow.png, .studyflow.svg or .studyflow.tif')
  .argument('<output>', 'target file; its extension picks the format. A .studyflow.tif from a .studyflow.png re-encodes its pixels as an LZW TIFF at the PNG\'s print size, the study and the pasted images carried over')
  .option('--into <image>', 'for a PNG, SVG or TIFF target: the image to embed into')
  .option('--modeler', 'for a PNG, SVG or TIFF target: draw the image by driving the modeler (repo workspace only)')
  .option('--origin <origin>', 'modeler dev server for --modeler (started if not up)', 'http://127.0.0.1:4175')
  .option('--dpi <dots>', 'for a TIFF target: its print size in dots per inch (default: the PNG\'s own when re-encoding one, else 300)', positive('--dpi'))
  .option('--mm-per-unit <mm>', 'for a TIFF the modeler draws: what a unit of the diagram is on paper, in mm (default 0.2, so a 36-unit event is 7.2 mm across)', positive('--mm-per-unit'))
  .option('--strict', 'write nothing and exit non-zero on reader warnings')
  .action(async (input: string, output: string, options: { into?: string; modeler?: boolean; origin?: string; dpi?: number; mmPerUnit?: number; strict?: boolean }) => {
    console.log(await convert(input, output, options, await metamodel()));
  });

const plugin = program
  .command('plugin')
  .description(`Plugins installed beside the CLI, in $STUDYFLOW_HOME/plugins (~/.studyflow/plugins): a vocabulary and runners a domain brings, found by validate, convert, mcp, run and the desktop app (ui).`);
plugin
  .command('add')
  .argument('<source>', 'a git URL or a folder holding the plugin\'s SKILL.md')
  .description('Install a plugin (a plugin of the same name is replaced).')
  .action((source: string) => {
    const added = addPlugin(source, home.plugins);
    console.log(`Installed ${added.manifest.name} in ${added.folder}${added.schemas.length > 0 ? ` (schema ${added.schemas.map((schema) => `${schema.prefix}:`).join(', ')})` : ''}`);
  });
plugin
  .command('list')
  .description('The installed plugins.')
  .action(() => {
    const plugins = installedPlugins(home.plugins);
    if (plugins.length === 0) console.log(`No plugin installed in ${home.plugins}.`);
    for (const { manifest, schemas } of plugins) {
      const runs = Object.keys(manifest.runtimes ?? {}).join(', ');
      const prefixes = schemas.map((schema) => `  ${schema.prefix}:`).join('');
      console.log(`${manifest.name}${prefixes}${runs ? `  runs in ${runs}` : ''}  ${manifest.description.split('. ')[0]}`);
    }
  });
plugin
  .command('remove')
  .argument('<name>', 'the installed plugin\'s name')
  .description('Uninstall a plugin.')
  .action((name: string) => {
    if (removePlugin(name, home.plugins)) {
      console.log(`Removed ${name} from ${home.plugins}`);
    } else {
      console.error(`No plugin ${name} in ${home.plugins}.`);
      process.exitCode = 1;
    }
  });

program
  .command('mcp')
  .description('Serve a studyflow to an AI assistant as a Model Context Protocol server on stdio: the canvas\'s study tools, `check`, and `save` back to the file, which the modeler, with the file open, brings up for review.')
  .argument('<file>', 'the .studyflow.yaml or BPMN XML file to edit')
  .action(async (file: string) => {
    await mcp(file, await metamodel());
  });

program
  .command('validate')
  .description('Check a studyflow: that it reads, its edges join what they may, it is sound, takes only paths the runners walk, reads only columns its schemas define, holds the content it registers by digest (a trial list, a consent form), and is valid BPMN 2.0 XML (against the OMG schema, with xmllint); once run, that its counts balance and its protocol is the one the run recorded.')
  .argument('<input>', 'file to check')
  .option('--strict', 'exit non-zero on warnings, not just errors')
  .action(async (input: string, options: { strict?: boolean }) => {
    const installed = installedPlugins(home.plugins);
    const report = await validate(input, loadAllSchemas(installed.flatMap((plugin) => plugin.schemas)), installed);
    for (const warning of report.warnings) console.warn(`warning: ${warning}`);
    for (const error of report.errors) console.error(`error: ${error}`);
    if (!report.ok || (options.strict && report.warnings.length > 0)) process.exitCode = 1;
    else console.log(`${input}: OK${report.warnings.length ? ` (${report.warnings.length} warning${report.warnings.length === 1 ? '' : 's'})` : ''}${report.note ? `, ${report.note}` : ''}`);
  });

program
  .command('prov')
  .description('Write a run\'s record as W3C PROV-O (Turtle): the run and each step as a prov:Activity under the study as its prov:Plan, and what they wrote, sent and made as prov:Entity. The `prov:` records in a study are Studyflow\'s own; this is their W3C form.')
  .argument('<record>', 'the run\'s events.jsonl, or the run repository holding it')
  .argument('[output]', 'the Turtle file to write (default: standard output)')
  .action((record: string, output?: string) => {
    console.log(prov(record, output));
  });

program
  .command('crate')
  .description('Package a run as a Workflow Run RO-Crate (https://w3id.org/ro/wfrun/workflow/0.6), to deposit in an archive: the study as run, its record and log, and the files its steps made and were given, copied into a folder beside ro-crate-metadata.json, which makes the study the workflow and each run a CreateAction with those files as its object and result.')
  .argument('<run>', 'the run repository, or the study as run in it')
  .argument('<output>', 'the folder to write the crate into: a new one, or an empty one')
  .requiredOption('--license <license>', 'what the crate is shared under, which RO-Crate requires: an SPDX license id (CC-BY-4.0), or a license\'s URL')
  .action(async (run: string, output: string, options: { license: string }) => {
    console.log(await crate(run, output, { ...options, published: new Date().toISOString().slice(0, 10) }, await metamodel()));
  });

program
  .command('ocel')
  .description('Write a run\'s record as an object-centric event log, OCEL 2.0 in JSON, for process mining (PM4Py\'s read_ocel2_json): each step, gateway decision, message and answer an event, a step\'s typed by its element\'s name, concerning the run, its participants, tasks, actors and datasets as objects. Flattened on participant, it replays on the study as BPMN XML.')
  .argument('<record>', 'the run\'s events.jsonl, or the run repository holding it')
  .argument('[output]', 'the JSON file to write (default: standard output)')
  .action((record: string, output?: string) => {
    console.log(ocel(record, output));
  });

const collect = (value: string, all: string[] = []): string[] => [...all, value];

program
  .command('run')
  .description('Execute a studyflow in the runtime it declares (or --runtime). `local` walks it on this machine (packages/runtime-local), once the plan passes the checks `validate` applies to it, and hands each element to the plugin that claims it.')
  .argument('<input>', 'studyflow file: .studyflow(.yaml), .bpmn/.xml, .studyflow.png, .studyflow.svg or .studyflow.tif')
  .option('--runtime <runtime>', 'override the document: local | browser')
  .option('--author <name>', 'who runs the study, as git writes an author (\'Name <email>\', the email optional): the run\'s commits and its record name them. Without it they name no one (studyflow-runner), never this machine\'s user')
  .option('--repo <dir>', 'the run repository to write into, its name being the run id (default: the study\'s own directory when it already lives in one, else a fresh ~/.studyflow/runs/<YYMMDD+codename>)')
  .option('--data-outside-history', 'keep the run\'s data out of the run repository\'s history: its commits hold the study and data.sha256, the SHA-256 of every other file in the run directory (the record, the log, each file a step wrote), which stay in the directory alone. Asked at a repository\'s first commit, every later run in it keeps it')
  .option('--inputs <dir>', 'also stage boundary inputs from this directory, after the study\'s own and before the working directory; repeatable', collect)
  .option('--from <ref>', 're-run from this point in the repository\'s history (a commit-ish), branching there')
  .option('--fresh', 'ignore the study\'s per-element run records and re-run every step')
  .option('--quiet', 'no console output; the log file is written either way')
  .option('--concurrency <n>', 'how many instances of a pool of several (participantMultiplicity) walk at once (default: 1, one after another). The protocol is the same at any n; the order the instances reach a random gateway is the run\'s, and the record keeps each participant\'s place and names the participant on each of its events', (value: string) => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1) throw new InvalidArgumentError('a whole number of 1 or more');
    return n;
  })
  .option('--runner <name=command>', 'override a discovered partial runner, or add one: COMMAND is started once, and speaks the hand-off protocol on its stdin and stdout; repeatable', collect)
  .option('--debug', 'keep the .cache folder, with the values after each element, and write the debug lines to studyflow.log')
  .option('--option <name[=value]>', 'an option for the runners, in plan.json `options` (`--option sim` drives a simulated robot, `--option auto` answers prompts with canned values); repeatable', collect)
  .option('--step-timeout <seconds>', 'stop a hand-off that takes longer, and fail its step', Number)
  .option('--clock <clock>', 'what the study\'s timers wait on: real, the machine\'s clock (default), or virtual, a clock that jumps ahead to the next timer whenever the run is idle, so a session three weeks after the last (P21D) starts at once; the run records that it used it, and the times it records are virtual', 'real')
  .option('--start-timeout <seconds>', 'stop the run when a runner takes longer to answer initialize (default: 600, as a first `uv run` installs its packages)', Number)
  .option('--allocation-seed <gateway=seed>', 'the seed of a random gateway that conceals its allocation (its seedDigest), held against that digest; `GATEWAY=@FILE` reads it from a file, out of the shell history. The executed copy reveals it; repeatable', collect)
  .action(async (input: string, options: RunOptions) => {
    const { run } = await import('@cli/run');
    process.exitCode = await run(input, options, await metamodel(), {
      env: process.env,
      cwd: process.cwd(),
      pid: process.pid,
      runs: home.runs,
      plugins: home.plugins,
      machine: MACHINE,
      interrupted: (stop) => {
        process.once('SIGINT', stop);
        return () => process.off('SIGINT', stop);
      },
      // A runner's question for the person running the study, only where there is a terminal to ask at.
      ask: !process.stdin.isTTY ? undefined : async (question) => {
        const terminal = createInterface({ input: process.stdin, output: process.stderr });
        try {
          return await terminal.question(`${question} `);
        } finally {
          terminal.close();
        }
      },
    });
  });

program
  .command('ui')
  .alias('edit')
  .description('Open the desktop app, on a studyflow when one is given: the modeler served from this machine, no network needed, in a window of its own (needs a Chromium: Chrome, Chromium, Brave or Edge; else the default browser).')
  .argument('[file]', 'studyflow to open: .studyflow(.yaml), .bpmn/.xml, .studyflow.png, .studyflow.svg or .studyflow.tif; a blank canvas without one')
  .option('--port <port>', 'port to listen on', '4174')
  .option('--host <host>', 'address to bind', '127.0.0.1')
  .option('--no-open', 'print the URL instead of opening a window')
  .option('--schemas <folder>', 'a folder of schemas laid out as the schemas repository\'s studyflow folder, which the modeler reads when its Settings put Local first', home.schemas)
  .action(async (file: string | undefined, options: { port: string; host: string; open: boolean; schemas: string }) => {
    const dirs = (process.env.PATH ?? '').split(path.delimiter);
    await ui(file, {
      root: shipped('dist', 'ui', 'app.html'),
      port: Number(options.port),
      host: options.host,
      open: options.open,
      installed: installedSchemas(home.plugins),
      schemas: options.schemas,
      recent: home.recent,
      clock: () => Date.now(),
      window: { app: chromium(process.platform, existsSync, dirs), profile: home.profile, platform: process.platform, env: process.env },
    });
  });

program
  .command('info')
  .description('Show what a studyflow file contains.')
  .argument('<input>', 'file to inspect')
  .option('--json', 'machine-readable output')
  .action(async (input: string, options: { json?: boolean }) => {
    const report = await info(input, await metamodel());
    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    const { study, file, protocol, protocolForAnyActor, elements, warnings } = report;
    console.log(`${study.name ?? study.id ?? '(unnamed study)'}${study.version ? ` v${study.version}` : ''}`);
    if (study.id) console.log(`  id: ${study.id}`);
    console.log(`  protocol: ${protocol}`);
    console.log(`  protocol for any actor: ${protocolForAnyActor}`);
    if (study.documentation) console.log(`  ${study.documentation.split('\n')[0]}`);
    console.log(`  source: ${file.kind}${file.container === 'text' ? '' : ` (embedded in ${file.container === 'tif' ? 'TIFF' : file.container.toUpperCase()})`}`);
    if (file.image) {
      const { width, height, dpi, widthMm, heightMm } = file.image;
      const mm = (value: number) => (Math.round(value * 10) / 10).toString();
      console.log(`  image: ${width} × ${height} px${dpi ? `, ${mm(widthMm!)} × ${mm(heightMm!)} mm at ${mm(dpi)} dpi` : ''}`);
    }
    const total = Object.values(elements).reduce((sum, n) => sum + n, 0);
    console.log(`  elements: ${total}`);
    for (const [type, n] of Object.entries(elements).sort((a, b) => b[1] - a[1])) {
      console.log(`    ${type}: ${n}`);
    }
    if (warnings.length) console.log(`  warnings: ${warnings.length} (run \`studyflow validate\` to see them)`);
  });

program.parseAsync().catch((err: unknown) => {
  console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
