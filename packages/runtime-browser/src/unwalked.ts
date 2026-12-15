import { STUDYFLOW } from '@core/constants';
import { GATEWAY_TYPES, Graph } from '@core/engine';
import { findByFlowNode, waitsForTime } from '@runner/nodes/registry';
import { peopleOf } from '@runner/session';
import type { Studyflow } from '@runner/studyflow';
import type { AnyNodeDefinition, ValidationIssue } from '@runner/nodes/types';
import { t } from '@runner/i18n';

/** Refuses what a page cannot carry before the first screen, so the study is never walked as a different one, and
 * warns of the data edges no screen fills. */
export function validateUnwalked(studyflow: Studyflow, nodes: readonly AnyNodeDefinition[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const locally = t('The local runtime carries it (`studyflow run --runtime local`).');
  const { model } = studyflow;
  const { elements } = studyflow.plan;
  const graph = new Graph(studyflow.plan);
  const talks = (id: string): boolean => {
    const { outgoing, incoming } = graph.exchange(elements[id]);
    return outgoing.length + incoming.length > 0;
  };
  /** Data outputs kept at a `uri`, which a page never saves. */
  const held = new Set<string>();
  for (const element of Object.values(elements)) {
    const label = element.name || element.id;
    const node = studyflow.flowNodes.get(element.id);
    const screen = node && findByFlowNode(nodes, node);
    const handed = screen && !waitsForTime(node) ? screen : undefined;
    if (node && handed && !('fallback' in handed.match && talks(element.id))) {
      // The Parameters wired into a step are bound before the walk, and a screen may read other wired data itself.
      const read = new Set(handed.reads?.(node));
      const unread = element.inputs.filter(({ source }) => {
        const wired = model.get(source);
        return !read.has(source) && !(wired && model.extensionType(wired) === STUDYFLOW.Parameters);
      });
      // An answering screen's result fills its step's data outputs, held for the run.
      const unwritten = handed.answers ? [] : element.outputs;
      if (handed.answers) for (const { target } of element.outputs) if (target && graph.uriOf(target)) held.add(target);
      if (unread.length + unwritten.length > 0) {
        issues.push({ nodeId: element.id, severity: 'warning', message: t("'{label}' reads or writes data along drawn edges, which this runtime's screens do not fill. {locally}", { label, locally }) });
      }
    }
    // A step no screen takes is passed over, but a gateway is the walk's whatever its type.
    if (node?.extensionType && !screen && !GATEWAY_TYPES.has(element.type) && element.type !== 'parallelGateway') {
      issues.push({ nodeId: element.id, severity: 'warning', message: t('This runtime has no screen for a {extensionType}: the run passes over this step without one.', { extensionType: node.extensionType }) });
    }
  }
  for (const id of held) {
    issues.push({ nodeId: id, severity: 'warning', message: t("'{name}' is kept at {uri}, which this runtime neither loads nor saves. {locally}", { name: elements[id].name || id, uri: String(graph.uriOf(id)), locally }) });
  }
  const people = peopleOf(elements);
  for (const flow of Object.values(elements).filter((element) => element.type === 'messageFlow')) {
    // A screen that plays the pool on its step's band holds the whole exchange the band stands for.
    const banded = studyflow.flowNodes.get(flow.attributes.band ?? '');
    if (banded && findByFlowNode(nodes, banded)?.playsBand?.(banded)) continue;
    for (const end of [flow.attributes.sourceRef, flow.attributes.targetRef]) {
      const element = end ? elements[end] : undefined;
      if (!element) continue;
      const label = element.name || element.id;
      if (element.type === 'participant' && !element.attributes.processRef && !people.has(element.id)) {
        issues.push({ nodeId: flow.id, message: t("'{label}' is a pool no one in the page plays, so no one answers what '{flow}' carries. {locally}", { label, flow: flow.name || flow.id, locally }) });
      }
      const node = studyflow.flowNodes.get(element.id);
      const screen = node && findByFlowNode(nodes, node);
      if (screen && !('fallback' in screen.match) && !waitsForTime(node)) {
        issues.push({ nodeId: flow.id, message: t("'{label}' is a screen, and a screen does not exchange messages along '{flow}'. {locally}", { label, flow: flow.name || flow.id, locally }) });
      }
    }
  }
  return issues;
}
