import type { Issue } from '@core/checks';
import { BPMN, PROV } from '@core/constants';
import { DIGEST, digestOf } from '@core/digest';
import { planElement } from '@core/engine/plan';
import { isElement, type Element, type StudyModel } from '@core/model/index';

type Concealing = { id: string; label: string; digest: string; algorithm: string; element: Element };

function concealing(model: StudyModel): Concealing[] {
  const found: Concealing[] = [];
  for (const element of model.all()) {
    if (!element.id || model.host(element) !== BPMN.ExclusiveGateway) continue;
    const plan = planElement(model, element);
    const attributes = plan.extensions[0]?.attributes ?? {};
    const digest = attributes.seedDigest;
    if (plan.branching !== 'random' || typeof digest !== 'string' || !digest) continue;
    const algorithm = typeof attributes.algorithm === 'string' ? attributes.algorithm : 'simple';
    found.push({ id: element.id, label: plan.name || element.id, digest, algorithm, element });
  }
  return found;
}

/** No seed conceals alternation: it deals the arms in turn, so anyone who saw the earlier participants foresees the next arm. */
export function checkConcealed(model: StudyModel): Issue[] {
  const issues: Issue[] = [];
  for (const { id, label, digest, algorithm } of concealing(model)) {
    if (!DIGEST.test(digest)) {
      issues.push({ severity: 'error', elementId: id, message: `${JSON.stringify(id)} has seedDigest: ${JSON.stringify(digest)}, which is not `
        + 'a digest: `sha256:` and 64 lowercase hex digits, the SHA-256 of the seed\'s text' });
    }
    if (algorithm === 'alternation') {
      issues.push({ severity: 'error', elementId: id, message: `'${label}' conceals an allocation by alternation, which anyone who saw the `
        + 'participants before can foresee whatever the seed: conceal a simple or a block allocation, or drop seedDigest' });
    }
  }
  return issues;
}

export function revealedSeed(element: Element): string | undefined {
  const values = Array.isArray(element.extensionElements) ? element.extensionElements : [];
  const revealed = values.filter((value): value is Element => isElement(value) && value.type === PROV.Activity
    && value.action === 'executed' && typeof value.allocationSeed === 'string' && value.allocationSeed !== '');
  return revealed.length === 0 ? undefined : revealed[revealed.length - 1].allocationSeed as string;
}

/** A revealed seed off its registered digest is an error: the draws are then not the ones the file committed to. */
export async function checkRevealed(model: StudyModel): Promise<{ issues: Issue[]; note?: string }> {
  const issues: Issue[] = [];
  const matched: string[] = [];
  for (const { id, label, digest, element } of concealing(model)) {
    const seed = revealedSeed(element);
    if (seed === undefined) continue;
    if (await digestOf(seed) === digest) matched.push(label);
    else issues.push({ severity: 'error', elementId: id, message: `'${label}' reveals a seed whose digest is not the seedDigest it registered: `
      + 'the seed or the digest was changed after the run, so its draws are not the ones the file committed to' });
  }
  return { issues, note: matched.length === 0 ? undefined : `allocation seed of ${matched.map((label) => `'${label}'`).join(', ')} matches its registered digest` };
}
