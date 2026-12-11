import type { BehaverseTaskPayload } from '@plugins/behaverse/browser/types';
import { readResponseSource, readPrompt, resolveLLMConfig } from '@plugins/behaverse/browser/botConfig';
import { selectResponse } from '@plugins/behaverse/browser/llm/bot';
import type { TrialHistoryEntry } from '@plugins/behaverse/browser/llm/types';
import type { AwaitingResponseDetail } from '@plugins/behaverse/browser/unityTopics';
import type { LogFn } from '@runner/nodes/types';

export type BotDecision = { response: string; agentId: string };

/** The model on the task's band answers the trial. A reply naming no option answers nothing: the trial's own response
 * window then ends it, a miss. A call that fails is no miss: it throws, and the task fails with it. */
export async function decideResponse(
  payload: BehaverseTaskPayload,
  detail: AwaitingResponseDetail,
  history: TrialHistoryEntry[],
  log?: LogFn,
): Promise<BotDecision | undefined> {
  if (readResponseSource(payload.bot) !== 'llm') return undefined;
  const llmConfig = resolveLLMConfig(payload.bot);
  const agentId = `${llmConfig.provider}:${llmConfig.model}`;
  log?.('task', `[${agentId}] trial ${detail.TrialIndex}: querying...`);
  const result = await selectResponse({
    taskId: payload.scene,
    taskConfig: payload.parameters,
    prompt: readPrompt(payload.bot),
    stimulus: detail.Stimulus,
    responseOptions: detail.ResponseOptions,
    trialIndex: detail.TrialIndex,
    history,
    ...(typeof detail.Screenshot === 'string' && detail.Screenshot.length > 0
      ? { screenshot: detail.Screenshot }
      : {}),
  }, llmConfig).catch((error: unknown) => {
    throw new Error(`${agentId} could not answer trial ${detail.TrialIndex}: ${error instanceof Error ? error.message : String(error)}`);
  });
  if (result.response === undefined) {
    log?.('error', `[${agentId}] trial ${detail.TrialIndex}: no answer, so a miss (${result.error})`);
    return undefined;
  }
  log?.('info', `[${agentId}] trial ${detail.TrialIndex} -> "${result.response}"`);
  return { response: result.response, agentId };
}
