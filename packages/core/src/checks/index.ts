import type { StudyModel } from '@core/model/index';
import { checkDataContract } from '@core/checks/data-contract';
import { checkDecisions } from '@core/checks/decisions';
import { checkComposed, checkMappings, checkValues } from '@core/checks/values';
import { checkExpressions } from '@core/checks/expressions';
import { checkFlowConsistency } from '@core/checks/flow-consistency';
import { checkIds } from '@core/checks/ids';
import { checkRunnerPaths } from '@core/checks/runner-paths';
import { checkSeal } from '@core/checks/seal';
import { checkConnected } from '@core/checks/connected';
import { checkEndpoints } from '@core/checks/endpoints';
import { checkEntryExit } from '@core/checks/entry-exit';
import { checkWrites } from '@core/checks/writes';
import { checkConcealed, checkRevealed } from '@core/checks/concealed';
import { checkLabels } from '@core/checks/labels';
import { checkResults } from '@core/checks/results';
import { checkExchanges } from '@core/checks/exchanges';
import { checkStores } from '@core/checks/stores';

export type Issue = {
  severity: 'error' | 'warning';
  elementId?: string;
  message: string;
  /** A one-move mend for an editor to offer: a node of BPMN type `append` after the node `after`, joined by a sequence flow. */
  fix?: { append: string; after: string };
};

/** `studyflow run` applies these before it starts a study. */
export function planChecks(model: StudyModel): Issue[] {
  return [
    ...checkIds(model), ...checkStores(model), ...checkEndpoints(model), ...checkConnected(model), ...checkRunnerPaths(model), ...checkExpressions(model), ...checkDecisions(model),
    ...checkMappings(model), ...checkValues(model), ...checkComposed(model), ...checkEntryExit(model), ...checkWrites(model), ...checkDataContract(model), ...checkConcealed(model), ...checkLabels(model),
    ...checkResults(model), ...checkExchanges(model),
  ];
}

/** Checks what a run left in the file; `note` says what matched. */
export async function recordChecks(model: StudyModel): Promise<{ issues: Issue[]; note?: string }> {
  const seal = await checkSeal(model);
  const revealed = await checkRevealed(model);
  const note = [seal.note, revealed.note].filter(Boolean).join(', ') || undefined;
  return { issues: [...checkFlowConsistency(model), ...seal.issues, ...revealed.issues], note };
}
