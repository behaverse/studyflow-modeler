/* A run as a Workflow Run RO-Crate (https://w3id.org/ro/wfrun/workflow/0.6, on RO-Crate 1.3); the mapping is in
 * README.md. */
import path from 'node:path';

import type { RunEvent } from '@core/engine';
import { signed } from '@runtime-local/stamps';
import { runIri } from '@runtime-local/w3c';

export type CrateFile = { bytes: number; sha256: string } | 'folder';

export type CrateParts = {
  /** The study as run, the workflow. */
  study: { path: string; name: string; description?: string; version?: string };
  /** By path; a file the record names that is not here is left out. */
  files: ReadonlyMap<string, CrateFile>;
  /** An SPDX license id (`CC-BY-4.0`), or a license's URL. */
  license: string;
  /** An ISO 8601 date. */
  published: string;
};

export const TRACES = { 'events.jsonl': 'The record of the runs: what happened, one event a line.', 'studyflow.log': 'The log of the runs.' };

const PROFILES: [id: string, name: string, version: string][] = [
  ['https://w3id.org/ro/wfrun/process/0.6', 'Process Run Crate', '0.6'],
  ['https://w3id.org/ro/wfrun/workflow/0.6', 'Workflow Run Crate', '0.6'],
  ['https://w3id.org/workflowhub/workflow-ro-crate/1.1', 'Workflow RO-Crate', '1.1'],
];

const STUDYFLOW = { '@id': '#studyflow', '@type': 'ComputerLanguage', name: 'Studyflow', url: { '@id': 'https://behaverse.org/studyflow-modeler/docs/' } };

const MEDIA_TYPES: Record<string, string> = {
  '.studyflow': 'application/yaml', '.yaml': 'application/yaml', '.yml': 'application/yaml', '.json': 'application/json',
  '.csv': 'text/csv', '.tsv': 'text/tab-separated-values', '.txt': 'text/plain', '.log': 'text/plain', '.md': 'text/markdown',
  '.html': 'text/html', '.xml': 'application/xml', '.bpmn': 'application/xml', '.ttl': 'text/turtle',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.tif': 'image/tiff', '.tiff': 'image/tiff', '.pdf': 'application/pdf',
};
/** JSON Lines has no media type: its format is the page that specifies it. */
const JSON_LINES = { '@id': 'https://jsonlines.org/', '@type': 'WebSite', name: 'JSON Lines' };

const ref = (id: string): { '@id': string } => ({ '@id': id });

function described(uri: string, file: CrateFile): Record<string, unknown> {
  if (file === 'folder') return {};
  const extension = path.posix.extname(uri).toLowerCase();
  return { encodingFormat: extension === '.jsonl' ? ref(JSON_LINES['@id']) : MEDIA_TYPES[extension], contentSize: String(file.bytes), sha256: file.sha256 };
}

/** `who` is `Name <email>` or a name, and may hold an ORCID. */
function personOf(who: string): Record<string, unknown> {
  const orcid = /\d{4}-\d{4}-\d{4}-\d{3}[\dX]/.exec(who)?.[0];
  const { name, email } = signed(who);
  return { '@id': orcid ? `https://orcid.org/${orcid}` : `#${encodeURIComponent(name)}`, '@type': 'Person', name, email: email || undefined };
}

type Run = { started: Extract<RunEvent, { event: 'started' }>; staged: Set<string>; failure?: string; finished?: Extract<RunEvent, { event: 'finished' }> };

/** For every run in `events`, which holds each run its repository redid. */
export function crateOf(events: readonly RunEvent[], parts: CrateParts): Record<string, unknown> {
  const { study, files } = parts;
  const runs: Run[] = [];
  /** The run that last made each file, and the data element that names each file made or staged. */
  const madeBy = new Map<string, Run>();
  const elementOf = new Map<string, string>();
  for (const happened of events) {
    const run = runs.at(-1);
    if (happened.event === 'started') runs.push({ started: happened, staged: new Set() });
    if (!run) continue;
    if (happened.event === 'created') madeBy.set(happened.uri, run);
    if (happened.event === 'imported') run.staged.add(happened.uri);
    if (happened.event === 'created' || happened.event === 'imported') elementOf.set(happened.uri, happened.id);
    if (happened.event === 'failed') run.failure ??= `${happened.id}: ${(happened.entry.error as { message?: string } | undefined)?.message ?? 'failed'}`;
    if (happened.event === 'finished') run.finished = happened;
  }

  const parameters = (made: boolean): string[] => [...new Set([...elementOf].filter(([uri]) => madeBy.has(uri) === made).map(([, element]) => element))].sort();
  const held = new Map([...elementOf].filter(([uri]) => files.has(uri)).map(([uri, element]) => {
    const file = files.get(uri)!;
    const id = file === 'folder' ? `${uri.replace(/\/$/, '')}/` : uri;
    return [uri, { '@id': id, '@type': file === 'folder' ? 'Dataset' : 'File', name: uri, ...described(uri, file), exampleOfWork: ref(`#${element}`) }];
  }));
  const parameter = (element: string): Record<string, unknown> => ({
    '@id': `#${element}`, '@type': 'FormalParameter', name: element,
    additionalType: [...held.values()].some((data) => data.exampleOfWork['@id'] === `#${element}` && data['@type'] === 'Dataset') ? 'Dataset' : 'File',
    conformsTo: ref('https://bioschemas.org/profiles/FormalParameter/1.0-RELEASE'),
  });
  const heldAs = (uri: string): { '@id': string }[] => (held.has(uri) ? [ref(held.get(uri)!['@id'])] : []);

  const people = new Map<string, Record<string, unknown>>();
  const actions = runs.map((run) => {
    const { started, finished } = run;
    const { who, with: tool, seed, plan, clock } = started.stamp as Record<string, string | number | undefined>;
    const person = typeof who === 'string' ? personOf(who) : undefined;
    if (person) people.set(person['@id'] as string, person);
    const ok = finished?.status === 'ok';
    const description = [tool && `walked by ${tool}`, seed !== undefined && `seed ${seed}`, plan && `protocol ${plan}`, clock === 'virtual' && 'on a virtual clock'].filter(Boolean).join(', ');
    return {
      '@id': runIri(started), '@type': 'CreateAction', name: `Run ${started.run} of ${study.name}`, description: description || undefined,
      instrument: ref(study.path), startTime: started.at, endTime: finished?.at, agent: person && ref(person['@id'] as string),
      object: [...run.staged].flatMap(heldAs), result: [...madeBy].filter(([, by]) => by === run).flatMap(([uri]) => heldAs(uri)),
      actionStatus: ref(`http://schema.org/${ok ? 'Completed' : 'Failed'}ActionStatus`),
      error: ok ? undefined : run.failure ?? (finished ? 'the run ended in error' : 'the record ends before the run finished'),
    };
  });

  const workflow = {
    '@id': study.path, '@type': ['File', 'SoftwareSourceCode', 'ComputationalWorkflow'], name: study.name,
    description: study.description, version: study.version, identifier: runs.at(-1)?.started.stamp.plan,
    programmingLanguage: ref(STUDYFLOW['@id']), ...(files.has(study.path) ? described(study.path, files.get(study.path)!) : {}),
    input: parameters(false).map((element) => ref(`#${element}`)), output: parameters(true).map((element) => ref(`#${element}`)),
  };
  const traces = Object.entries(TRACES).filter(([name]) => files.has(name)).map(([name, description]) => ({
    '@id': name, '@type': 'File', name, description, ...described(name, files.get(name)!), about: actions.map((action) => ref(action['@id'])),
  }));
  const entities = [workflow, ...held.values(), ...traces];
  const license = /^https?:\/\//.test(parts.license) ? parts.license : `https://spdx.org/licenses/${parts.license}`;
  const last = runs.at(-1)?.started.run;
  const root = {
    '@id': './', '@type': 'Dataset', conformsTo: PROFILES.map(([id]) => ref(id)),
    name: last ? `Run ${last} of ${study.name}` : study.name,
    description: study.description ?? `${study.name} as run, with its record, its log, and the files its steps made and were given.`,
    datePublished: parts.published, license: ref(license), mainEntity: ref(study.path),
    hasPart: entities.map((data) => ref(data['@id'])), mentions: actions.map((action) => ref(action['@id'])),
  };
  const jsonLines = entities.some((data) => path.posix.extname(data['@id']).toLowerCase() === '.jsonl');
  return {
    '@context': ['https://w3id.org/ro/crate/1.3/context', 'https://w3id.org/ro/terms/workflow-run/context'],
    '@graph': [
      { '@id': 'ro-crate-metadata.json', '@type': 'CreativeWork', conformsTo: ref('https://w3id.org/ro/crate/1.3'), about: ref('./') },
      root,
      ...PROFILES.map(([id, name, version]) => ({ '@id': id, '@type': 'CreativeWork', name, version })),
      { '@id': license, '@type': 'CreativeWork', name: parts.license },
      workflow, STUDYFLOW,
      ...[...parameters(false), ...parameters(true)].map(parameter),
      ...actions, ...people.values(), ...held.values(), ...traces,
      ...(jsonLines ? [JSON_LINES] : []),
    ],
  };
}
