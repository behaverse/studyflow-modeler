/**
 * A template's picture for the Add panel's Templates view: what it drops, drawn as the New Study dialog draws a study (the
 * canvas's own drawing, its glyphs inlined). A template that drops a container shows its inside; one that drops a pool, or
 * a single shape, shows that. Drawn once per template, as an image the panel shows, and kept with the metamodel it was
 * drawn from: a plugin turned on or off is another metamodel, which draws its own.
 */

import { Study, renderSvg } from '@canvas/index.ts';
import { isExpandable } from '@core/document/outline';
import { StudyModel, type Element } from '@core/model/index';
import type { Metamodel } from '@core/model/metamodel';
import { readStudy } from '@core/model/yaml';
import { resolveIcon } from '@modeler/app/draw/icons';

/** A study with nothing in it, to drop each template into. */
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

/** The picture of `template` as an image URL, or nothing when it cannot be drawn. */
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
