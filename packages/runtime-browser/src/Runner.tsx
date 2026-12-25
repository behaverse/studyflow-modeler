import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MACHINE } from '@core/engine';
import { clearDiagramHandoff, readDiagramHandoff } from '@core/storage';
import { readParameters, resolveRunSource } from '@runner/source';
import { describeForDebug, isDebug } from '@runner/debug';
import { DebugPanel } from '@runner/nodes/DebugPanel';
import { closingWords, downloadLabel, isKept, type Answers } from '@runner/answers';
import type { Session } from '@runner/session';
import { named, play, type NodeOutcome } from '@runner/play';
import type { Job } from '@runner/jobs';
import { findByType, loadNodes, type Nodes } from '@runner/nodes';
import { nodeStyles } from '@runner/nodes/styles';
import type { LogKind, NodeProps, ValidationIssue } from '@runner/nodes/types';
import type { RunObserver } from '@runner/observers';
import { t } from '@runner/i18n';
import { whereOf } from '@runner/where';

export const layout = {
  page: 'flex flex-col h-screen',
  title: 'font-semibold text-ink-strong text-sm leading-tight',
  /** Where the run stands, in words (`where.ts`). */
  where: 'text-[0.6875rem] text-ink-secondary',
  meta: 'text-[0.6875rem] text-ink-faint',
  body: 'relative flex flex-1 min-h-0',
  stage: 'relative flex-1 bg-runner-stage',
  cover: 'absolute inset-0 flex items-center justify-center bg-runner-stage/85 text-on-stage text-sm transition-opacity duration-300',
  coverShown: 'opacity-100',
  terminal: 'absolute inset-0 flex flex-col items-center justify-center gap-3 bg-runner-stage/90 p-8 text-on-stage overflow-y-auto',
  terminalTitle: 'text-lg font-semibold',
  terminalBody: 'max-w-prose text-sm text-on-stage/70 text-center',
  terminalList: 'max-w-prose w-full text-xs text-on-stage/60 space-y-1 font-mono',
  logsToggle: 'absolute top-3 right-3 z-20 text-[0.6875rem] bg-runner-stage/70 hover:bg-runner-stage/85 text-on-stage rounded px-2.5 py-1 transition-colors',
  sidebar: 'absolute top-0 right-0 bottom-0 w-80 bg-runner-sidebar border-l border-runner-line-strong flex flex-col p-3 text-sm shadow-float transition-transform duration-200 z-10',
  sidebarOpen: 'translate-x-0',
  sidebarClosed: 'translate-x-full',
  sidebarHeader: 'flex items-start justify-between gap-2 mb-3 pb-2 border-b border-runner-line-strong',
  sidebarInfo: 'flex flex-col gap-1 min-w-0',
  sidebarInfoMetaRow: 'flex flex-col gap-0.5',
  sidebarClose: 'text-ink-faint hover:text-ink text-lg leading-none shrink-0',
  recordToggle: 'flex items-center gap-2 mb-3 text-xs text-ink-muted select-none cursor-pointer',
  recordLink: 'mb-3 text-xs text-ink-strong underline self-start',
  sidebarList: 'space-y-1 flex-1 min-h-0 overflow-y-auto',
  helpPage: 'p-6 max-w-xl mx-auto',
  helpTitle: 'text-2xl font-semibold mb-3',
  helpText: 'mb-4 text-ink-secondary',
  helpExample: 'bg-runner-sidebar p-3 text-xs mt-4',
  uploadButton: 'inline-flex items-center gap-2 cursor-pointer bg-action hover:bg-action-hover text-on-action text-sm font-medium px-4 py-2 rounded transition-colors',
  uploadInput: 'sr-only',
} as const;

export const logColor: Record<LogKind, string> = {
  info: 'text-ink-secondary',
  task: 'text-info-700',
  ok: 'text-success-700',
  error: 'text-danger-700',
  skip: 'text-warning-700',
};

type NodeRendererProps = {
  nodes: Nodes['nodes'];
  job: Job;
  session: Session;
  answers: Answers;
  download: () => void;
  /** `?debug`: a heavy screen is a card naming what would run there. */
  debug: boolean;
  log: (kind: LogKind, message: string) => void;
  onResolve: (outcome: NodeOutcome) => void;
};

function NodeRenderer({ nodes, job, session, answers, download, debug, log, onResolve }: NodeRendererProps) {
  const resolvedRef = useRef(false);

  const resolveOnce = useCallback((outcome: NodeOutcome) => {
    if (resolvedRef.current) return;
    resolvedRef.current = true;
    onResolve(outcome);
  }, [onResolve]);

  const complete = useCallback(() => resolveOnce({ kind: 'complete' }), [resolveOnce]);
  const abort = useCallback((reason: string) => resolveOnce({ kind: 'abort', reason }), [resolveOnce]);

  const def = findByType(nodes, job.type);

  useEffect(() => {
    if (!def) resolveOnce({ kind: 'abort', reason: `the browser runner has no screen for '${job.type}' steps` });
  }, [def, job.type, resolveOnce]);

  if (!def) return null;

  // One interception rather than a branch inside every heavy node.
  if (def.heavy && debug) {
    return <DebugPanel card={describeForDebug(job.node, def.type)} onContinue={complete} />;
  }

  const Component = def.Component;
  return <Component {...({ job, session, answers, download, log, complete, abort } as NodeProps<any>)} />;
}

type Log = { kind: LogKind; message: string };

const demoFiles = import.meta.glob(
  '#assets/demos/*.studyflow',
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;

/** `diagram=<name>` runs the shipped `<name>.studyflow`. */
const DEMOS: Record<string, string> = Object.fromEntries(
  Object.entries(demoFiles).map(([path, url]) => [
    path.split('/').pop()!.replace(/\.studyflow$/, ''),
    url,
  ]),
);

export function Runner() {
  // The query string is fixed for the page's life: read it once, so the effects below have stable inputs.
  const { source, handoffId, parameters, debug, join } = useMemo(() => {
    const { search } = window.location;
    const params = new URLSearchParams(search);
    const found = resolveRunSource(params.get('diagram') ?? '', DEMOS);
    return { source: found, handoffId: found?.kind === 'handoff' ? found.id : '', parameters: readParameters(params), debug: isDebug(search), join: search ? '&' : '?' };
  }, []);

  const [loading] = useState(loadNodes);
  const [loaded, setLoaded] = useState<Nodes | null>(null);
  const [seed, setSeed] = useState<number | undefined>();
  const [xml, setXml] = useState<string | null>(null);
  const [phase, setPhase] = useState('idle');
  const [log, setLog] = useState<Log[]>([]);
  const [currentJob, setCurrentJob] = useState<Job | null>(null);
  // Each screen shown is a new one, a step reached again included, so it starts afresh and takes its own click.
  const [shown, setShown] = useState(0);
  const [studyflowName, setStudyflowName] = useState<string | null>(null);
  const [blockingIssues, setBlockingIssues] = useState<ValidationIssue[]>([]);
  const [runError, setRunError] = useState<string | undefined>();
  const [logsOpen, setLogsOpen] = useState(false);
  const [toggles, setToggles] = useState<NonNullable<RunObserver['toggle']>[]>([]);
  const ranOnce = useRef(false);
  const resolverRef = useRef<((outcome: NodeOutcome) => void) | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [held, setHeld] = useState<Answers>('safe');
  const [downloaded, setDownloaded] = useState(false);
  const answers = downloaded ? 'downloaded' : held;
  const kept = isKept(answers);
  const label = downloadLabel(answers);
  // Only an end event's screen closes a run by itself. Any other would stay up once the run is over, its buttons dead.
  const over = phase === 'aborted' || (['done', 'error'].includes(phase) && !!currentJob && currentJob.type !== 'end');
  const logListRef = useRef<HTMLOListElement>(null);
  const stickToBottom = useRef(true);

  // A plain update, as nodes log from their effects, where React refuses flushSync; a caller that needs its line shown
  // at once flushes it itself.
  const addLog = useCallback((kind: LogKind, message: string) => {
    setLog((prev) => [...prev, { kind, message }]);
  }, []);

  const handleResolve = useCallback((outcome: NodeOutcome) => {
    const resolver = resolverRef.current;
    if (resolver) {
      resolverRef.current = null;
      resolver(outcome);
    }
  }, []);

  useEffect(() => {
    void loading.then((found) => {
      setLoaded(found);
      setToggles(found.observers.flatMap((observer) => observer.toggle ?? []));
    });
  }, [loading]);

  const download = useCallback(() => {
    downloadRecord(session!);
    setDownloaded(true);
  }, [session]);

  // From the first answers until they are kept, the browser asks before the page is closed, reloaded or left.
  useEffect(() => {
    if (kept) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [kept]);

  const onLogScroll = useCallback((e: React.UIEvent<HTMLOListElement>) => {
    const el = e.currentTarget;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  }, []);

  useEffect(() => {
    const el = logListRef.current;
    if (logsOpen && el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [log, logsOpen]);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!source) return;
    if (source.kind === 'handoff') {
      const stored = readDiagramHandoff(source.id);
      if (stored) {
        setXml(stored);
      } else {
        addLog('error', `No study was handed over for diagram=${source.id}.`);
        setRunError(
          'This link has expired or was already used. Ask for a new one, or open the '
          + 'study in the modeler and press Run again.',
        );
        setPhase('error');
      }
      return;
    }
    fetch(source.url).then((r) => r.text()).then(setXml).catch((err) => {
      addLog('error', `Could not fetch ${source.url}: ${err}`);
      setRunError(
        `The study at ${source.url} could not be loaded. `
        + 'Check that the address is right and reachable from this browser.',
      );
      setPhase('error');
    });
  }, [source, addLog]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!xml || ranOnce.current) return;
    ranOnce.current = true;

    void (async () => {
      let begun = false;
      await play(xml, { parameters, loading, machine: MACHINE, newId: () => crypto.randomUUID(), join }, {
        log: addLog,
        phase: setPhase,
        answers: setHeld,
        started: (started, studyflow) => {
          setSession(started);
          setSeed(studyflow.seed);
          setStudyflowName(studyflow.studyflowId ?? null);
        },
        refused: setBlockingIssues,
        failed: setRunError,
        show: (job) => {
          begun = true;
          setCurrentJob(job);
          setShown((count) => count + 1);
          // A file downloaded before lacks what is answered on this screen.
          setDownloaded(false);
          return new Promise<NodeOutcome>((resolve) => { resolverRef.current = resolve; });
        },
        expired: () => handleResolve({ kind: 'complete' }),
      });
      // The handed-over study is released once its run ends, however it ended. One turned away opens again at a better address.
      if (handoffId && begun) clearDiagramHandoff(handoffId);
    })();
  }, [xml, addLog, handleResolve, handoffId, parameters, loading, join]);

  // A link that names a study it cannot load says why, below; only a link that names none asks for a file.
  if (!xml && !source) return <Help onFileLoaded={setXml} />;

  return (
    <div className={layout.page}>
      <main className={layout.body}>
        <div className={layout.stage}>
          {over ? (
            <div className={layout.terminal} role="alert">
              <p className={layout.terminalTitle}>{t('The study has ended')}</p>
              <p className={layout.terminalBody}>{closingWords(answers)}</p>
              {label && <button type="button" className={nodeStyles.secondaryButton} onClick={download}>{label}</button>}
            </div>
          ) : currentJob && loaded ? (
            <NodeRenderer
              key={shown}
              nodes={loaded.nodes}
              job={currentJob}
              session={session!}
              answers={answers}
              download={download}
              debug={debug}
              log={addLog}
              onResolve={handleResolve}
            />
          ) : phase === 'invalid' ? (
            <div className={layout.terminal} role="alert" data-testid="runner-invalid">
              <p className={layout.terminalTitle}>{t('This study cannot run')}</p>
              <ul className={layout.terminalList}>
                {blockingIssues.map((issue, i) => (
                  <li key={i}>{named(issue)}</li>
                ))}
              </ul>
            </div>
          ) : phase === 'error' ? (
            <div className={layout.terminal} role="alert" data-testid="runner-error">
              <p className={layout.terminalTitle}>{t('The study could not start')}</p>
              <p className={layout.terminalBody}>
                {runError ?? t('Something went wrong before the first step. Open the logs for the details.')}
              </p>
            </div>
          ) : (
            <div className={`${layout.cover} ${layout.coverShown}`}>
              <span>{t('Preparing the study...')}</span>
            </div>
          )}
          {/* The open drawer closes by its own button. */}
          {!logsOpen && (
            <button type="button" onClick={() => setLogsOpen(true)} className={layout.logsToggle}>
              {t('Logs')}</button>
          )}
        </div>
        <aside
          className={`${layout.sidebar} ${logsOpen ? layout.sidebarOpen : layout.sidebarClosed}`}
          aria-hidden={!logsOpen}
        >
          <div className={layout.sidebarHeader}>
            <div className={layout.sidebarInfo}>
              <span className={layout.title}>{studyflowName ?? t('Untitled study')}</span>
              <div className={layout.sidebarInfoMetaRow}>
                <span className={layout.where} data-testid="runner-where">{whereOf(phase, currentJob)}</span>
                {seed != null && <span className={layout.meta}>{t('Seed {seed}', { seed })}</span>}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLogsOpen(false)}
              className={layout.sidebarClose}
              aria-label={t('Close Logs')}
            >
              ×
            </button>
          </div>
          {toggles.map((toggle) => <ObserverToggle key={toggle.label} toggle={toggle} />)}
          {session && ['done', 'aborted', 'error'].includes(phase) && (
            <button type="button" className={layout.recordLink} onClick={download}>
              {t('Download the data (events.jsonl)')}</button>
          )}
          <ol ref={logListRef} onScroll={onLogScroll} className={layout.sidebarList}>
            {log.map((entry, i) => (
              <li key={i} className={logColor[entry.kind]}>{entry.message}</li>
            ))}
          </ol>
        </aside>
      </main>
    </div>
  );
}

function ObserverToggle({ toggle }: { toggle: NonNullable<RunObserver['toggle']> }) {
  const [on, setOn] = useState(toggle.get);
  return (
    <label className={layout.recordToggle}>
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => { toggle.set(e.target.checked); setOn(toggle.get()); }}
        className="accent-action"
      />
      <span>{toggle.label}</span>
    </label>
  );
}

function downloadRecord(session: Session): void {
  const text = session.getRecord().map((event) => JSON.stringify(event)).join('\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([`${text}\n`], { type: 'application/x-ndjson' }));
  link.download = 'events.jsonl';
  link.click();
  URL.revokeObjectURL(link.href);
}

function Help({ onFileLoaded }: { onFileLoaded: (xml: string) => void }) {
  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then(onFileLoaded);
  };

  return (
    <div className={layout.helpPage}>
      <h1 className={layout.helpTitle}>{t('Run a Study')}</h1>
      <p className={layout.helpText}>
        {t('Choose a {file} file, or open this page with a {parameter} parameter: a URL to fetch, or the id of a study the modeler handed over. Everything else in the address sets a parameter of the study.', { file: <code>.studyflow.yaml</code>, parameter: <code>diagram</code> })}</p>
      <label className={layout.uploadButton}>
        <input
          type="file"
          accept=".studyflow,.yaml,.yml,.bpmn,.xml"
          onChange={onChange}
          className={layout.uploadInput}
        />
        <span>{t('Choose a File...')}</span>
      </label>
      <pre className={layout.helpExample}>
        {t('run?diagram=URL&seed=42&participant=1')}{'\n\n'}
        {t('run?diagram=behaverse&task=BCS&timeline=XCIT_BCS_02')}</pre>
    </div>
  );
}
