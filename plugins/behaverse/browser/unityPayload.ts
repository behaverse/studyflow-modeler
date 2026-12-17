import { gameConfig } from '@plugins/behaverse/browser/unitySettings';
import { actorOf, buildOf, promptOf, readBehaverseAttribute, splitModel } from '@plugins/behaverse/browser/parser';
import { BEHAVERSE_TASK_TYPE, WHO_ANSWERS_KEYS, type BehaverseTaskPayload } from '@plugins/behaverse/browser/types';
import type { FlowNode } from '@runner/flow';
import type { Session } from '@runner/session';

const UNITY_BUILD = 'assessment-unity';

/** Who is running what: Unity stamps these onto every event it records. */
export function withRunIdentity(
  payload: BehaverseTaskPayload,
  session: Session,
): BehaverseTaskPayload {
  const { agentId, sessionId, studyflow } = session;
  return {
    ...payload,
    ...(agentId ? { agent: { id: agentId } } : {}),
    ...(studyflow.studyId ? { studyId: studyflow.studyId } : {}),
    ...(studyflow.studyflowId ? { studyflowId: studyflow.studyflowId } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...(studyflow.studyflowHash ? { studyflowHash: studyflow.studyflowHash } : {}),
  };
}

export function getBehaverseTaskPayload(node: FlowNode): BehaverseTaskPayload | null {
  if (node.extensionType !== BEHAVERSE_TASK_TYPE) return null;
  const build = buildOf(node);
  if (build === null) return null;
  // Only the Unity build has a web export here.
  if (build !== UNITY_BUILD) {
    throw new Error(`behaverse:Task '${node.id}' names the build ${build}, which the browser runner cannot play yet. `
      + `Name behaverse://${UNITY_BUILD}, or no build, to play it on the Unity build.`);
  }

  const instrument = readBehaverseAttribute(node.model, node.element, 'instrument') ?? '';
  if (!instrument || instrument === 'undefined') {
    throw new Error(
      `behaverse:Task '${node.id}' has no instrument, so the browser runner cannot tell which task to load. `
      + 'Set instrument to a task the Unity build ships.',
    );
  }
  // The task's `timeline` is the one place that says what runs; it keys the bridge's completion matcher too.
  const timeline = readBehaverseAttribute(node.model, node.element, 'timeline');
  if (!timeline) {
    throw new Error(
      `behaverse:Task '${node.id}' names no timeline, so it has no trials to run. `
      + 'Set timeline to one the build ships for the instrument (e.g. XCIT_NB_01), or to one the Parameters wired into it define under Timelines.',
    );
  }

  // The task's GameConfig is what the Parameters wired into it say, merged.
  const parameters = { ...node.parameters };
  // `Bot:` is not GameConfig: it says how a bot plays the task, and goes to Unity as the payload's own `bot`.
  const authoredBot = parameters.Bot;
  delete parameters.Bot;
  const botSettings = authoredBot && typeof authoredBot === 'object' && !Array.isArray(authoredBot)
    ? { ...(authoredBot as Record<string, unknown>) }
    : undefined;
  const authored = WHO_ANSWERS_KEYS.filter((key) => botSettings && key in botSettings);
  if (authored.length > 0) {
    throw new Error(
      `behaverse:Task '${node.id}': \`Bot:\` sets how the build's bot plays, not who answers (${authored.join(', ')}). `
      + 'Draw who takes the task instead: the participant on its band, or the pool its message flows reach.',
    );
  }

  // Who takes the task is its participant (band, message flow, or pool): a person, or a bot of some kind.
  const actor = actorOf(node.model, node.element);
  const agentType: 'human' | 'bot' = actor.kind && actor.kind !== 'human' ? 'bot' : 'human';

  // `scene` is the wire's name for the instrument (Unity's `Activity.Scene`).
  const payload: BehaverseTaskPayload = {
    scene: instrument,
    timeline,
    agentType,
    configMode: 'builtin',
    metadata: { studyflowNodeId: node.id },
  };

  // `Timelines` defines timelines; Unity null-merges `parameters` over the build's own, so an empty entry would erase one, not name it.
  const timelines = parameters.Timelines as Record<string, unknown> | undefined;
  if (timelines && typeof timelines === 'object') {
    const empty = Object.keys(timelines).filter((name) => timelines[name] == null);
    if (empty.length > 0) {
      throw new Error(
        `behaverse:Task '${node.id}' defines no timeline called ${empty.join(', ')}: `
        + 'Timelines defines timelines; the one that runs is the task\'s timeline.',
      );
    }
  }
  if (Object.keys(parameters).length > 0) {
    payload.configMode = 'inline';
    // A model answers each trial from outside the build.
    payload.parameters = gameConfig(node.id, instrument, timeline, parameters, actor.kind === 'llm');
  }

  if (agentType === 'bot') {
    const bot = botSettings ?? {};
    if (actor.kind === 'llm') {
      // The model on the band answers each trial, told what the Prompt wired into the task says.
      const [provider, model] = splitModel(actor.model, node.id);
      bot.ResponseSource = 'llm';
      bot.LLM = { Provider: provider, Model: model };
      const prompt = promptOf(node.model, node.element);
      if (prompt) bot.Prompt = prompt;
    } else if (!(actor.kind === 'software' && actor.model === 'behaverse://bot')) {
      // Anyone else answers along the task's message flows, which only the local runtime carries.
      throw new Error(
        `'${node.id}' is taken by a ${actor.kind} participant, which answers over message flows in the local runtime. `
        + 'The browser runner plays a person, a model on the task\'s band, or the build\'s random bot (software, `implementation: behaverse://bot`).',
      );
    }
    if (Object.keys(bot).length > 0) payload.bot = bot;
  }

  return payload;
}

/** Whether the screen plays who takes the task: a model it asks at each trial, or the build's bot. */
export function playsBand(node: FlowNode): boolean {
  return getBehaverseTaskPayload(node)?.agentType === 'bot';
}
