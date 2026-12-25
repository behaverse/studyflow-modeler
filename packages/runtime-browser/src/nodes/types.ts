import type { ComponentType } from 'react';
import type { Answers } from '@runner/answers';
import type { Job } from '@runner/jobs';
import type { FlowNode } from '@runner/flow';
import type { Session } from '@runner/session';
import type { Studyflow } from '@runner/studyflow';

export type LogKind = 'info' | 'task' | 'ok' | 'error' | 'skip';

export type LogFn = (kind: LogKind, message: string) => void;

export type NodeProps<J extends Job = Job> = {
  job: J;
  /** Run state; `session.setVariable` is how a node publishes what it collected. */
  session: Session;
  /** Where the answers are, for a last screen: closing the page may lose them. */
  answers: Answers;
  /** Gives the participant the run's record as a file. */
  download: () => void;
  log: LogFn;
  complete: () => void;
  abort: (reason: string) => void;
};

export type ValidationIssue = {
  /** None for what is about no step (a value the link leaves unset). */
  nodeId?: string;
  message: string;
  /** `error` (the default) stops the run; `warning` is reported and the run proceeds. */
  severity?: 'error' | 'warning';
};

type NodeMatcher =
  | { scheme: string }
  | { extensionType: string }
  | { bpmnType: string | string[] }
  | { fallback: 'task' };

/** `C` is what `prepare` fetches for the validators (a build manifest, say); the runner never reads it. */
export interface NodeDefinition<J extends Job = Job, C = unknown> {
  type: J['type'];
  match: NodeMatcher;
  toJob: (node: FlowNode) => J | null;
  Component: ComponentType<NodeProps<J>>;
  /** Whether this screen plays the pool on its step's band, holding the exchange itself; else a band naming a program
   * is refused. */
  playsBand?: (node: FlowNode) => boolean;
  /** The ids of the data objects wired into the step that this screen reads itself; the page warns of any other. */
  reads?: (node: FlowNode) => string[];
  /** This screen gives a result (`session.answer`), written along its step's data outputs; else the page warns of them. */
  answers?: boolean;
  /** A long screen (an engine, a long instrument): `?debug=1` shows a card naming it instead. */
  heavy?: boolean;
  /** Runs once per studyflow before validation; what it returns reaches this definition's validators. */
  prepare?: (studyflow: Studyflow, log: LogFn) => Promise<C | undefined>;
  /** Runs once per flow node this definition matches. */
  validateNode?: (node: FlowNode, studyflow: Studyflow, context?: C) => ValidationIssue[];
  /** Runs once per studyflow, for checks that span nodes this definition does not match. */
  validateStudyflow?: (studyflow: Studyflow, context?: C) => ValidationIssue[];
}

export type AnyNodeDefinition = NodeDefinition<any, any>;
