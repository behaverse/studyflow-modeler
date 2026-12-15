import { SCHEMA_LOAD_FAILURES, PLUGINS } from '@core/notation/loader';
import { existsSync } from 'node:fs';
import path from 'node:path';

import { checkImplementations } from '@core/checks/implementations';
import { checkMaterials } from '@core/checks/materials';
import { checkRecorded } from '@core/checks/recorded';
import type { InstalledPlugin } from '@cli/plugins';
import { materialReader } from '@cli/materials';
import { planChecks, recordChecks } from '@core/checks';
import { checkSoundness } from '@core/checks/soundness';
import { readRecord } from '@cli/record';
import { asXml, parseSource, readSource } from '@cli/studyfile';
import type { Metamodel } from '@core/model/metamodel';
import { xsdViolations } from '@cli/xsd';

export type ValidateReport = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  /** Added to the OK line, such as that the protocol is still the one a run recorded. */
  note?: string;
};

/** `installed` adds the schemes a step's implementation may name. */
export async function validate(input: string, metamodel: Metamodel, installed: InstalledPlugin[]): Promise<ValidateReport> {
  const errors: string[] = [];
  const warnings: string[] = [];

  let source;
  try {
    source = await readSource(input);
  } catch (err) {
    return { ok: false, errors: [err instanceof Error ? err.message : String(err)], warnings };
  }

  for (const failure of SCHEMA_LOAD_FAILURES) {
    warnings.push(`schema ${failure.sourceName} failed to load: ${failure.message}`);
  }

  let note: string | undefined;
  try {
    const { model, warnings: readerWarnings } = await parseSource(source, metamodel);
    warnings.push(...readerWarnings);
    // What a run left in the file; nothing in a file no run has stamped.
    const record = await recordChecks(model);
    // An executed copy in its run repository has the run's record beside it: what the file keeps is read off it.
    const beside = path.join(path.dirname(input), 'events.jsonl');
    const events = existsSync(beside) ? readRecord(beside) : [];
    const recorded = events.length > 0 ? checkRecorded(model, events) : [];
    for (const { severity, message } of [...planChecks(model), ...checkImplementations(model, new Set([...PLUGINS, ...installed.map((plugin) => plugin.manifest)].flatMap((plugin) => plugin.schemes ?? []))), ...record.issues, ...recorded]) {
      (severity === 'error' ? errors : warnings).push(message);
    }
    // Every way the study can go, explored, once the plan checks pass.
    const soundness = errors.length === 0 ? await checkSoundness(model) : { issues: [] };
    for (const { message } of soundness.issues) warnings.push(message);
    // Materials registered by their content (a trial list, a consent form), read beside the study or at their address.
    const materials = await checkMaterials(model, materialReader(input));
    for (const { severity, message } of materials.issues) (severity === 'error' ? errors : warnings).push(message);
    const recordNote = record.note && events.length > 0 && recorded.length === 0 ? `${record.note}; its state is its record's` : record.note;
    note = [soundness.note, materials.note, recordNote].filter(Boolean).join(', ') || undefined;
    // The BPMN XML the study is written as, against the OMG's schema: what another BPMN tool reads.
    const violations = xsdViolations(await asXml(source, metamodel));
    if (violations === undefined) warnings.push('the BPMN XML was not checked against the BPMN 2.0 schema: this machine has no xmllint');
    for (const violation of violations ?? []) errors.push(`the BPMN XML breaks the BPMN 2.0 schema at ${violation}`);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  return { ok: errors.length === 0, errors, warnings, note };
}
