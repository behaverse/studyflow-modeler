/**
 * The skills' features: each skill whose `SKILL.md` names a modeler module (`metadata.modeler`) gives what it adds in
 * its `modeler.ts` (`SkillModule`), and becomes a feature named after the skill, which the entry hands boot after the
 * app's own (`index.tsx`).
 */

import { SKILLS } from '@core/notation/loader';
import type { SkillManifest } from '@core/notation/skill';
import type { FeatureModule, SkillModule } from '@modeler/app/feature';

// Loads every skill's `modeler.ts` eagerly, so the entry can hand boot the skills' features. The module is always
// that file; `metadata.modeler` in `SKILL.md` says that the skill has one.
const modules = import.meta.glob('@skills/*/modeler.ts', { eager: true, import: 'default' }) as Record<string, SkillModule>;

function loadSkillModules(): { skill: SkillManifest; module: SkillModule }[] {
  const loaded: { skill: SkillManifest; module: SkillModule }[] = [];
  for (const skill of SKILLS) {
    if (!skill.modelerModule) continue;
    const key = Object.keys(modules).find((path) => path.endsWith(`/${skill.name}/${skill.modelerModule}`));
    if (!key) {
      console.error(`[studyflow skill] ${skill.name}/SKILL.md names modeler ${skill.modelerModule}, but there is no such module`);
      continue;
    }
    loaded.push({ skill, module: modules[key] });
  }
  return loaded;
}

const BY_SKILL = loadSkillModules();

/** Each skill's feature: its name and its manifest's description, over what its `modeler.ts` adds. */
export const SKILL_FEATURES: readonly FeatureModule[] = BY_SKILL.map(({ skill, module }) => ({
  feature: { ...module, id: skill.name, label: skill.name, description: skill.description },
  skill,
}));
