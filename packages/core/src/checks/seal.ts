import type { StudyModel } from '@core/model/index';
import { protocolDigest } from '@core/document/digest';
import type { Issue } from '@core/checks';
import { PROV } from '@core/constants';

const short = (digest: string): string => `${digest.slice(0, 'sha256:'.length + 12)}…`;

/** The newest run's recorded protocol (`plan`) against the file's now: a match is a note, a mismatch a warning. */
export async function checkSeal(model: StudyModel): Promise<{ issues: Issue[]; note?: string }> {
  const root = model.primaryRoot();
  const record = (root ? model.entries(root) : []).findLast((entry) => entry.type === PROV.Activity && entry.action === 'executed' && typeof entry.plan === 'string') as { plan: string; run?: string } | undefined;
  if (!record) return { issues: [] };
  const now = await protocolDigest(model);
  if (now === record.plan) return { issues: [], note: `protocol matches run ${record.run} (${short(now)})` };
  return {
    issues: [{ severity: 'warning', message: `protocol changed since run ${record.run}: recorded ${short(record.plan)}, now ${short(now)}` }],
  };
}
