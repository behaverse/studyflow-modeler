import { checkEntryExit } from '@core/checks/entry-exit';
import { PLUGINS } from '@core/notation/loader';
import { validateUnwalked } from '@runner/unwalked';
import type { RunObserver } from '@runner/observers';
import type { Studyflow } from '@runner/studyflow';
import type { AnyNodeDefinition, LogFn, ValidationIssue } from '@runner/nodes/types';
import { findByFlowNode } from '@runner/nodes/registry';

/** What a node module exports: the screens it defines, and what watches a run, if anything does. */
type NodeModule = { nodes?: AnyNodeDefinition[]; observers?: RunObserver[] };

// The built-in kinds: each `<kind>/index.tsx` here.
const builtIn = import.meta.glob<NodeModule>('./*/index.tsx', { eager: true });
// The plugins' modules, in their `browser/` folders: the one a `SKILL.md` names as `runtimes.browser` is the plugin's.
const pluginModules = import.meta.glob<NodeModule>('@plugins/*/browser/**/*.tsx');

/** The screens the page has and the observers of its runs. */
export type Nodes = { nodes: readonly AnyNodeDefinition[]; observers: readonly RunObserver[] };

/** Every screen and observer in reach: the built-in kinds', then each plugin's, in the plugins' order. Two screens of one
 * type are refused. */
export async function loadNodes(): Promise<Nodes> {
  const modules = Object.values(builtIn);
  for (const plugin of PLUGINS) {
    const entry = plugin.runtimes?.browser;
    if (typeof entry !== 'string') continue;
    const key = Object.keys(pluginModules).find((candidate) => candidate.endsWith(`/${plugin.name}/${entry}`));
    if (!key) {
      console.error(`[studyflow plugin] ${plugin.name}/SKILL.md names runtimes.browser ${entry}, but there is no such module`);
      continue;
    }
    modules.push(await pluginModules[key]());
  }
  const nodes = modules.flatMap((module) => module.nodes ?? []);
  const twice = nodes.find((node, index) => nodes.findIndex((other) => other.type === node.type) !== index);
  if (twice) throw new Error(`Two screens take '${twice.type}' steps: one node type, one definition.`);
  return { nodes, observers: modules.flatMap((module) => module.observers ?? []) };
}

export function findByType(nodes: readonly AnyNodeDefinition[], type: string): AnyNodeDefinition | undefined {
  return nodes.find((n) => n.type === type);
}

export async function validate(studyflow: Studyflow, nodes: readonly AnyNodeDefinition[], log: LogFn): Promise<ValidationIssue[]> {
  // The consent form a page fetches and the code it hands are what `studyflow validate` checks too.
  const entryExit = checkEntryExit(studyflow.model).map(({ elementId, severity, message }) => ({ nodeId: elementId, severity, message }));
  const issues: ValidationIssue[] = [...entryExit, ...validateUnwalked(studyflow, nodes)];

  // The context a definition prepares (a build manifest, say) goes to its own validators only.
  const contexts = new Map<AnyNodeDefinition, unknown>();
  for (const def of nodes) {
    const context = def.prepare ? await def.prepare(studyflow, log) : undefined;
    contexts.set(def, context);
    issues.push(...(def.validateStudyflow?.(studyflow, context) ?? []));
  }

  for (const node of studyflow.flowNodes.values()) {
    const def = findByFlowNode(nodes, node);
    if (def?.validateNode) issues.push(...def.validateNode(node, studyflow, contexts.get(def)));
  }
  return issues;
}
