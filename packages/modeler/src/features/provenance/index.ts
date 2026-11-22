import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { ICONS } from '@modeler/app/icons';
import { attachElementKey } from '@modeler/features/provenance/elementKey';
import { ProvenanceView } from '@modeler/features/provenance/Provenance';
import { ReplayFace } from '@modeler/features/provenance/ReplayFace';

/**
 * The provenance: a view of the run trail's records, each run's, and their replay on the canvas. `p` opens it from the
 * palette, and on a selected element shows that element's records alone. The trail a save stamps is the core's
 * (`app/provenance/`), so a study keeps its trail with this feature off.
 */
export const feature: Feature = {
  id: 'provenance',
  label: t('Provenance'),
  description: t('The run trail: the records of each run, and their replay on the canvas.'),
  attach: attachElementKey,
  faces: [{ mode: 'replay', Face: ReplayFace, width: 'w-[50rem]' }],
  views: [{ id: 'provenance', label: t('Provenance'), icon: ICONS.history, keywords: 'runs history record', paletteKey: 'p', View: ProvenanceView }],
};

export * as bus from '@modeler/features/provenance/commands';
