import { Study, renderSvg } from '@canvas/index.ts';
import type { StudyModel } from '@core/model/index';
import { resolveIcon } from '@modeler/app/draw/icons';

/** Glyphs are inlined so a task's type and a gateway's kind read on the card; a study with no drawing gets one drafted into `model`. */
export function drawPreview(model: StudyModel, doc: Document): string {
  return renderSvg(Study.of(model), { iconResolver: (key, element) => resolveIcon(model.metamodel.catalog, key, element), document: doc });
}
