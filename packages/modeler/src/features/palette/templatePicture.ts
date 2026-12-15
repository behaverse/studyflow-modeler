/** A template's picture for the Add panel, drawn once and kept per metamodel: turning a plugin on or off makes another. */

import { Study, renderSvg } from '@canvas/index.ts';
import { isExpandable } from '@core/document/outline';
import { StudyModel, type Element } from '@core/model/index';
import type { Metamodel } from '@core/model/metamodel';
import { readStudy } from '@core/model/yaml/text';
import { resolveIcon } from '@modeler/app/draw/icons';

const EMPTY = 'id: template-picture\nschemas: {}\nStudy_1:\n  type: Process\n';

const PICTURES = new WeakMap<Metamodel, Map<string, string | undefined>>();

function draw(template: string, metamodel: Metamodel): string | undefined {
  const study = Study.of(new StudyModel(readStudy(EMPTY, metamodel, () => {}), metamodel));
  const made = study.add({ template, at: { x: 0, y: 0 } });
  const record = made.id === undefined ? undefined : study.get(made.id);
  if (!made.ok || record?.kind !== 'node') return undefined;
  const iconResolver = (key: string, element?: Element) => resolveIcon(metamodel.catalog, key, element);
  const svg = renderSvg(study, { iconResolver, document, ...(isExpandable(record.type) ? { scope: record.id } : {}) });
  return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
}

export function templatePicture(template: string, metamodel: Metamodel): string | undefined {
  const pictures = PICTURES.get(metamodel) ?? new Map<string, string | undefined>();
  PICTURES.set(metamodel, pictures);
  if (!pictures.has(template)) {
    try {
      pictures.set(template, draw(template, metamodel));
    } catch (err) {
      console.warn(`The template ${template} could not be drawn:`, err);
      pictures.set(template, undefined);
    }
  }
  return pictures.get(template);
}
