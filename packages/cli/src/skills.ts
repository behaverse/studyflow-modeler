/**
 * Skills installed beside the CLI rather than shipped in it: `studyflow skill add <git-url | folder>` puts one in
 * `$STUDYFLOW_HOME/skills/<name>` (`~/.studyflow/skills`), where `validate`, `convert`, `mcp` and `run` find it: its
 * schema joins the shipped ones, and the local runtime finds its runner there as it finds a shipped skill's. Each
 * function here takes that folder (`home`), which the entry works out (`home.ts`).
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { parseSkillManifest, readSkills, type Skill } from '@core/notation/skill';

export type InstalledSkill = Skill & { folder: string };

/** Every skill installed in `home`, each read from its `SKILL.md` and its schema. */
export function installedSkills(home: string): InstalledSkill[] {
  if (!existsSync(home)) return [];
  return readdirSync(home, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(home, entry.name, 'SKILL.md')))
    .map((entry) => readSkill(path.join(home, entry.name)))
    .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
}

/** The skill in `folder`, read as every skill is (`readSkills`); one that does not read is refused, with what is wrong. */
function readSkill(folder: string): InstalledSkill {
  const file = (name: string): string | undefined => (existsSync(path.join(folder, name)) ? readFileSync(path.join(folder, name), 'utf8') : undefined);
  const { skills, failures } = readSkills({ [path.basename(folder)]: file('SKILL.md') ?? '' }, (_folder, schema) => file(schema));
  if (failures.length > 0) throw new Error(failures.map(({ sourceName, message }) => `${sourceName}: ${message}`).join('; '));
  return { folder, ...skills[0] };
}

/** Install the skill at `source`, a folder or a git URL, in `home` under the name its `SKILL.md` gives; a skill of that name is replaced. */
export function addSkill(source: string, home: string): InstalledSkill {
  const local = existsSync(source);
  const staging = local ? path.resolve(source) : path.join(mkdtempSync(path.join(tmpdir(), 'studyflow-skill-')), 'skill');
  if (!local) execFileSync('git', ['clone', '--depth', '1', source, staging], { stdio: 'pipe' });
  const manifest = parseSkillManifest(readFileSync(path.join(staging, 'SKILL.md'), 'utf8'));
  const target = path.join(home, manifest.name);
  rmSync(target, { recursive: true, force: true });
  cpSync(staging, target, { recursive: true, filter: (file) => path.basename(file) !== '.git' });
  if (!local) rmSync(path.dirname(staging), { recursive: true, force: true });
  return readSkill(target);
}

export function removeSkill(name: string, home: string): boolean {
  const target = path.join(home, name);
  if (!existsSync(target)) return false;
  rmSync(target, { recursive: true, force: true });
  return true;
}

/** Each installed skill's schema as its text, for the desktop app, which loads it beside the shipped ones. */
export function installedSchemas(home: string): { skill: string; description: string; schema: string; source: string }[] {
  return installedSkills(home).flatMap(({ folder, manifest }) => manifest.schemas.map((schema) => (
    { skill: manifest.name, description: manifest.description, schema: `${manifest.name}/${schema}`, source: readFileSync(path.join(folder, schema), 'utf8') })));
}
