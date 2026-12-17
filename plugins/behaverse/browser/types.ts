export type BehaverseBotPayload = Record<string, unknown>;

export const BEHAVERSE_TASK_TYPE = 'behaverse:Task';

// Relative, so the iframe resolves under any base; the build lives under the runner's /run/.
export const BEHAVERSE_RUNTIME_URL = './assessment-unity';

export function buildBehaverseIframeSrc(): string {
  return `${BEHAVERSE_RUNTIME_URL}/index.html?skipDebugMenu=1`;
}

/** Bot keys the runner sets from the drawing (the model on the task's band, the Prompt wired into the task), stripped
 * before Unity; `BotReflection.Apply` throws on unknown fields. */
export const RUNNER_ONLY_BOT_KEYS = ['LLM', 'Prompt'] as const;

/** Who answers a task is the drawing's to say: a `Bot:` entry naming one of these is refused. */
export const WHO_ANSWERS_KEYS = ['ResponseSource', ...RUNNER_ONLY_BOT_KEYS] as const;

/** `scene` is the wire's name for the task family (`NB`); `parameters` layers over the build's own
 * Resources/<scene>.json. */
export type BehaverseTaskPayload = {
  scene: string;
  timeline: string;
  configMode: 'builtin' | 'inline';
  parameters?: Record<string, unknown>;
  agentType: 'human' | 'bot';
  bot?: BehaverseBotPayload;
  metadata: { studyflowNodeId: string };
  agent?: { id: string };
  /** BDM `study_id`. */
  studyId?: string;
  studyflowId?: string;
  /** BDM `session_uuid`. */
  sessionId?: string;
  studyflowHash?: string;
};

export type ManifestTask = {
  id: string;
  scene?: string;
  timelines: string[];
};

export type Manifest = {
  version: number;
  tasks: ManifestTask[];
};
