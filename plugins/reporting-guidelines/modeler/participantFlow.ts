// Who entered, left and completed, read off the control flow and a run's counts; no guideline's own. Its rules: SKILL.md.
import { BPMN } from '@core/constants';
import { idOf, isElement, type Element, type StudyModel, type Value } from '@core/model/index';
import { META_KEY, resolvePlaceholdersIn, resolveStateIn, type StateTree } from '@core/model/state';
import { sentenceCase, withoutCount } from '@plugins/reporting-guidelines/modeler/svg';

/** `excluded` is before allocation; the vocabulary's four are after it. */
export type Attrition = 'excluded' | 'not-received' | 'lost-to-follow-up' | 'discontinued' | 'excluded-from-analysis';

const STATED: ReadonlySet<string> = new Set(['not-received', 'lost-to-follow-up', 'discontinued', 'excluded-from-analysis']);

const UNSAID = 'Reason not given';

export type Exit = {
  /** The boundary event left through, or the flow taken out. */
  id: string;
  /** The diagram's own words: the flow's name, else the event's, else its end's. */
  reason: string;
  n: number;
  attrition: Attrition;
};

export type Arm = {
  /** The flow out of the allocation gateway. */
  id: string;
  name: string;
  allocated: number;
  /** Who started the arm's first activity, less those turned away; absent when the arm has no activity of its own. */
  received?: number;
  exits: Exit[];
  /** Absent when the arm joins the others before the end. */
  completed?: number;
};

/** Before the allocation gateway, at it, in one arm, or past where the arms join. */
export type Region = 'before' | 'allocation' | 'shared' | { arm: number };

export type ParticipantFlow = {
  /** The process, or sub-process, the allocation gateway sits in. */
  container: Element;
  allocation: Element;
  /** The eligibility screen before allocation, when drawn. */
  screening?: Element;
  entered: number;
  excluded: Exit[];
  allocated: number;
  arms: Arm[];
  /** Past where the arms' paths join. */
  shared: { exits: Exit[]; completed?: number };
  /** Before the first run, every count is a 0 nobody took. */
  counted: boolean;
  region(id: string): Region | undefined;
};

const listIn = (value: Value | undefined): Value[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);

const definitionsOf = (element: Element): string[] => listIn(element.eventDefinitions).filter(isElement).map((definition) => definition.type);

const isTimer = (element: Element): boolean => definitionsOf(element).includes(BPMN.TimerEventDefinition);

const isErrorEnd = (element: Element): boolean => definitionsOf(element).includes(BPMN.ErrorEventDefinition);

function schemaTypeOf(model: StudyModel, element: Element) {
  return model.metamodel.catalog.getType(model.extensionType(element));
}

/** Whether `tag` is in the schema type's `meta.tags`, its own or inherited. */
export function hasTag(model: StudyModel, element: Element, tag: string): boolean {
  return schemaTypeOf(model, element)?.tags.includes(tag) ?? false;
}

/** Tokens that reached element or flow `id`; 0 where no run did. */
export function reached(model: StudyModel, id: string): number {
  const count = resolveStateIn(model, id, 'reached');
  return typeof count === 'number' ? count : 0;
}

/** An element's name as a document quotes it. */
export function nameOf(model: StudyModel, element: Element | undefined): string {
  if (!element || typeof element.name !== 'string' || typeof element.id !== 'string') return '';
  return sentenceCase(withoutCount(resolvePlaceholdersIn(model, element.name, element.id)));
}

/** The innermost lane of `container` that lists `id`. */
export function laneOf(container: Element, id: string): Element | undefined {
  const search = (laneSets: Value | undefined): Element | undefined => {
    for (const set of listIn(laneSets).filter(isElement)) {
      for (const lane of listIn(set.lanes).filter(isElement)) {
        const inner = search(lane.childLaneSet);
        if (inner) return inner;
        if (listIn(lane.flowNodeRef).some((ref) => idOf(ref) === id)) return lane;
      }
    }
    return undefined;
  };
  return search(container.laneSets);
}

/** `element` or its ancestor that sits directly in `container`. */
export function topLevelIn(model: StudyModel, container: Element, element: Element): Element | undefined {
  for (let at: Element | undefined = element; at; at = model.parentOf(at)) {
    if (model.parentOf(at) === container) return at;
  }
  return undefined;
}

type Flow = { id: string; element: Element; source: string; target: string };

/** A container's flow nodes; a token moves along a sequence flow, or from an activity into a boundary event on it. */
class Graph {
  readonly nodes = new Map<string, Element>();
  readonly flows: Flow[] = [];
  private readonly forward = new Map<string, string[]>();
  private readonly along = new Map<string, string[]>();
  private readonly back = new Map<string, string[]>();

  constructor(model: StudyModel, container: Element) {
    const add = (map: Map<string, string[]>, from: string, to: string): void => { map.set(from, [...(map.get(from) ?? []), to]); };
    for (const item of listIn(container.flowElements).filter(isElement)) {
      if (typeof item.id !== 'string') continue;
      if (model.isA(item, BPMN.SequenceFlow)) {
        const source = idOf(item.sourceRef);
        const target = idOf(item.targetRef);
        if (source && target) this.flows.push({ id: item.id, element: item, source, target });
      } else if (model.isA(item, BPMN.FlowNode)) this.nodes.set(item.id, item);
    }
    for (const { source, target } of this.flows) {
      add(this.forward, source, target);
      add(this.along, source, target);
      add(this.back, target, source);
    }
    for (const [id, node] of this.nodes) {
      const host = model.isA(node, BPMN.BoundaryEvent) ? idOf(node.attachedToRef) : null;
      if (!host) continue;
      add(this.forward, host, id);
      add(this.back, id, host);
    }
  }

  private walk(from: string, edges: Map<string, string[]>): Set<string> {
    const seen = new Set([from]);
    const stack = [from];
    while (stack.length > 0) {
      for (const next of edges.get(stack.pop()!) ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        stack.push(next);
      }
    }
    return seen;
  }

  /** Where a token at `from` can come to; `normal` follows sequence flows alone, never into a boundary event. */
  reach(from: string, normal = false): Set<string> {
    return this.walk(from, normal ? this.along : this.forward);
  }

  /** Where a token reaching `to` can have been, `to` included. */
  origins(to: string): Set<string> {
    return this.walk(to, this.back);
  }
}

function stated(model: StudyModel, element: Element | undefined): Attrition | undefined {
  const value = element ? model.attribute(element, 'attrition') : undefined;
  return typeof value === 'string' && STATED.has(value) ? value as Attrition : undefined;
}

/** An eligibility screen's exclusion reason, in CONSORT's words. */
function screeningReason(model: StudyModel, screen: Element): string {
  const texts = (name: string): string[] => listIn(model.attribute(screen, name))
    .map((entry) => (typeof entry === 'string' ? entry : isElement(entry) && typeof entry.body === 'string' ? entry.body : ''))
    .map((text) => text.trim()).filter(Boolean);
  const inclusion = texts('inclusionCriteria');
  const exclusion = texts('exclusionCriteria');
  if (inclusion.length > 0 && exclusion.length > 0) return 'Not meeting eligibility criteria';
  if (exclusion.length > 0) return exclusion.length === 1 ? `Meeting exclusion criterion: ${exclusion[0]}` : 'Meeting exclusion criteria';
  return inclusion.length === 1 ? `Not meeting inclusion criterion: ${inclusion[0]}` : 'Not meeting inclusion criteria';
}

/** Undefined when no gateway allocates at random; else the first, in the file's order, with two flows or more out. */
export function participantFlowOf(model: StudyModel): ParticipantFlow | undefined {
  for (const allocation of model.elements()) {
    if (schemaTypeOf(model, allocation)?.meta.strategy !== 'random') continue;
    const container = model.parentOf(allocation);
    if (!container || typeof allocation.id !== 'string') continue;
    const graph = new Graph(model, container);
    const armFlows = graph.flows.filter((flow) => flow.source === allocation.id);
    if (armFlows.length >= 2) return readFlow(model, container, allocation, graph, armFlows);
  }
  return undefined;
}

function readFlow(model: StudyModel, container: Element, allocation: Element, graph: Graph, armFlows: Flow[]): ParticipantFlow {
  const at = allocation.id!;
  const before = graph.origins(at);
  before.delete(at);
  const after = armFlows.map((flow) => graph.reach(flow.target));
  const armsAt = (id: string): number[] => after.flatMap((nodes, arm) => (nodes.has(id) ? [arm] : []));
  const region = (id: string): Region | undefined => {
    if (id === at) return 'allocation';
    if (before.has(id)) return 'before';
    const arms = armsAt(id);
    return arms.length === 0 ? undefined : arms.length === 1 ? { arm: arms[0] } : 'shared';
  };

  const flowsOut = (id: string): Flow[] => graph.flows.filter((flow) => flow.source === id);
  const endsFrom = (id: string): Element[] => [...graph.reach(id)].map((node) => graph.nodes.get(node))
    .filter((node): node is Element => !!node && model.isA(node, BPMN.EndEvent));
  /** Its one flow's name, else its own, else, when `out` (its path never completes), its end's. */
  const reasonAt = (event: Element, out: boolean): string => {
    const flows = flowsOut(event.id!);
    return (flows.length === 1 ? nameOf(model, flows[0].element) : '') || nameOf(model, event) || (out ? nameOf(model, endsFrom(event.id!)[0]) : '') || UNSAID;
  };

  // Before allocation, a way out that cannot come to the gateway is an exclusion.
  const screening = [...before].map((id) => graph.nodes.get(id)).find((node): node is Element => !!node && hasTag(model, node, 'screening'));
  const excluded: Exit[] = [];
  for (const item of listIn(container.flowElements).filter(isElement)) {
    const id = item.id;
    if (typeof id !== 'string') continue;
    const flow = graph.flows.find((candidate) => candidate.id === id);
    if (flow && before.has(flow.source) && flow.target !== at && !before.has(flow.target)) {
      const source = graph.nodes.get(flow.source);
      const reason = source && hasTag(model, source, 'screening')
        ? screeningReason(model, source)
        : nameOf(model, flow.element) || nameOf(model, graph.nodes.get(flow.target)) || UNSAID;
      excluded.push({ id, reason, n: reached(model, id), attrition: 'excluded' });
    } else if (graph.nodes.has(id) && model.isA(item, BPMN.BoundaryEvent) && !before.has(id) && before.has(idOf(item.attachedToRef) ?? '')) {
      excluded.push({ id, reason: reasonAt(item, true), n: reached(model, id), attrition: 'excluded' });
    }
  }

  // After it: a plain end is a completion; an exit is a boundary event reaching none, or a flow into an error or attrition end.
  const normal = graph.reach(at, true);
  const isExitEnd = (node: Element): boolean => isErrorEnd(node) || stated(model, node) !== undefined;
  const completions = new Set([...normal].filter((id) => {
    const node = graph.nodes.get(id);
    return !!node && model.isA(node, BPMN.EndEvent) && !isExitEnd(node);
  }));
  const completes = (id: string): boolean => [...graph.reach(id)].some((node) => completions.has(node));

  const arms: Arm[] = armFlows.map((flow) => ({
    id: flow.id,
    name: nameOf(model, flow.element) || nameOf(model, graph.nodes.get(flow.target)) || flow.id,
    allocated: reached(model, flow.id),
    exits: [],
  }));
  const shared: ParticipantFlow['shared'] = { exits: [] };
  const exitsOf = (where: Region | undefined): Exit[] | undefined => (where === 'shared' ? shared.exits : typeof where === 'object' ? arms[where.arm].exits : undefined);
  /** The node each exit left, for `received`. */
  const leftFrom = new Map<string, string>();

  for (const item of listIn(container.flowElements).filter(isElement)) {
    const id = item.id;
    if (typeof id !== 'string') continue;
    if (graph.nodes.has(id) && model.isA(item, BPMN.BoundaryEvent)) {
      const host = idOf(item.attachedToRef) ?? '';
      const exits = exitsOf(region(host));
      // One stating attrition counts even where its path completes: not received, yet followed up.
      if (!exits || (stated(model, item) === undefined && completes(id))) continue;
      const ends = endsFrom(id);
      const attrition = stated(model, item) ?? (ends.length === 1 ? stated(model, ends[0]) : undefined) ?? (isTimer(item) ? 'lost-to-follow-up' : 'discontinued');
      exits.push({ id, reason: reasonAt(item, !completes(id)), n: reached(model, id), attrition });
      leftFrom.set(id, host);
      continue;
    }
    const flow = graph.flows.find((candidate) => candidate.id === id);
    const target = flow ? graph.nodes.get(flow.target) : undefined;
    if (!flow || !target || !normal.has(flow.source) || !model.isA(target, BPMN.EndEvent) || !isExitEnd(target)) continue;
    const exits = exitsOf(flow.source === at ? { arm: armFlows.indexOf(flow) } : region(flow.source));
    if (!exits) continue;
    exits.push({ id, reason: nameOf(model, flow.element) || nameOf(model, target) || UNSAID, n: reached(model, id), attrition: stated(model, target) ?? 'discontinued' });
    leftFrom.set(id, flow.source);
  }

  const isActivity = (node: Element | undefined): boolean => !!node && (model.isA(node, BPMN.Activity) || model.isA(node, BPMN.ChoreographyActivity));
  armFlows.forEach((flow, index) => {
    const own = [...graph.reach(flow.target, true)].filter((id) => armsAt(id).length === 1);
    const first = own.find((id) => isActivity(graph.nodes.get(id)));
    if (!first) return;
    const turnedAway = arms[index].exits.filter((exit) => exit.attrition === 'not-received' && leftFrom.get(exit.id) === first);
    arms[index].received = reached(model, first) - turnedAway.reduce((sum, exit) => sum + exit.n, 0);
  });

  // A completion counts in the region its flow into the end leaves from.
  for (const flow of graph.flows) {
    if (!completions.has(flow.target)) continue;
    const where = flow.source === at ? { arm: armFlows.indexOf(flow) } : region(flow.source);
    if (where === 'shared') shared.completed = (shared.completed ?? 0) + reached(model, flow.id);
    else if (typeof where === 'object') arms[where.arm].completed = (arms[where.arm].completed ?? 0) + reached(model, flow.id);
  }

  const allocated = reached(model, at);
  const starts = [...before].map((id) => graph.nodes.get(id)).filter((node): node is Element => !!node && model.isA(node, BPMN.StartEvent));
  const entered = starts.length > 0
    ? starts.reduce((sum, start) => sum + reached(model, start.id!), 0)
    : allocated + excluded.reduce((sum, exit) => sum + exit.n, 0);

  const state: StateTree = model.study.state ?? {};
  const counted = state[META_KEY]?.reached !== undefined;
  return { container, allocation, screening, entered, excluded, allocated, arms, shared, counted, region };
}
