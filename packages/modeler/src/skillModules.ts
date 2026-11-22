/**
 * The skills' features: each skill whose `SKILL.md` names a modeler module (`metadata.modeler`) gives what it adds in
 * its `modeler.ts` (`SkillModule`), and becomes a feature named after the skill, which the entry hands boot after the
 * app's own (`index.tsx`).
 */

import type { TypeCatalog } from '@core/notation';
import { SKILLS, schemasOfSkill } from '@core/notation/loader';
import type { SkillManifest } from '@core/notation/skill';
import type { ExportFormat } from '@modeler/app/diagram/formats';
import type { SaveDestination } from '@modeler/app/export/destinations';
import type { CanvasView, FeatureModule, InspectorSection, Opener, ReportingDocument, SkillModule } from '@modeler/app/feature';
import type { SettingsSection } from '@modeler/app/settings/sections';

// Loads every skill's `modeler.ts` eagerly, because the format lists are built once, at load. The module is
// always that file; `metadata.modeler` in `SKILL.md` says that the skill has one.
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
const LOADED = BY_SKILL.map(({ module }) => module);

/** Each skill's feature: its name and its manifest's description, over what its `modeler.ts` adds. */
export const SKILL_FEATURES: readonly FeatureModule[] = BY_SKILL.map(({ skill, module }) => ({
  feature: { ...module, id: skill.name, label: skill.name, description: skill.description },
  skill,
}));

export const SKILL_EXPORT_FORMATS: ExportFormat[] = LOADED.flatMap((module) => module.exports ?? []);
/** The examples the skills feature, each as `<skill>/<example>`. */
export const SKILL_FEATURED_EXAMPLES: ReadonlySet<string> = new Set(
  BY_SKILL.flatMap(({ skill, module }) => (module.featured ?? []).map((example) => `${skill.name}/${example}`)),
);
export const SKILL_OPENERS: Opener[] = LOADED.flatMap((module) => module.opens ?? []);
export const SKILL_INSPECTOR_SECTIONS: InspectorSection[] = LOADED.flatMap((module) => module.sections ?? []);
export const SKILL_SETTINGS_SECTIONS: SettingsSection[] = LOADED.flatMap((module) => module.settings ?? []);
export const SKILL_SAVE_DESTINATIONS: SaveDestination[] = LOADED.flatMap((module) => module.destinations ?? []);
export const SKILL_CANVAS_VIEWS: CanvasView[] = LOADED.flatMap((module) => module.canvasViews ?? []);

/**
 * The reporting documents of the skills in use, in the skills' order: a skill that ships a schema offers its own
 * while `catalog`, the open study's, holds that schema (Settings, Extensions), so switching the skill off takes its
 * documents away with its elements; one that ships none always offers them.
 */
export function reportingDocuments(catalog: TypeCatalog): ReportingDocument[] {
  const inUse = ({ skill }: { skill: SkillManifest }): boolean => {
    const prefixes = schemasOfSkill(skill.name).map((model) => model.prefix);
    return prefixes.length === 0 || prefixes.some((prefix) => catalog.schemaFor(prefix) !== undefined);
  };
  return BY_SKILL.filter(inUse).flatMap(({ module }) => module.documents ?? []);
}
