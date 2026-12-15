import type { Issue } from '@core/checks';
import type { StudyModel } from '@core/model/index';

/** A plugin declares its schemes in `SKILL.md` (`metadata.schemes`); an unknown one is a warning, since another machine
 * may have its plugin. */
export function checkImplementations(model: StudyModel, schemes: ReadonlySet<string>): Issue[] {
  const issues: Issue[] = [];
  for (const element of model.all()) {
    const value = element.implementation;
    if (typeof value !== 'string' || !model.propertyAt(element, 'implementation')) continue;
    const id = model.ownerOf(element);
    const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value)?.[1]?.toLowerCase();
    if (!scheme) {
      issues.push({ severity: 'warning', elementId: id, message: `${JSON.stringify(id)} names ${JSON.stringify(value)}, which is no <scheme>://<ref> a runner can claim` });
    } else if (!schemes.has(scheme)) {
      issues.push({ severity: 'warning', elementId: id, message: `${JSON.stringify(id)} names ${scheme}://, which no loaded plugin runs (${[...schemes].sort().join(', ')})` });
    }
  }
  return issues;
}
