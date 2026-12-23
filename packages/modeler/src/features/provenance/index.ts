import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { ICONS } from '@modeler/app/icons';
import { attachElementKey } from '@modeler/features/provenance/elementKey';
import { ProvenanceView } from '@modeler/features/provenance/Provenance';
import { ReplayFace } from '@modeler/features/provenance/ReplayFace';

/** The run trail's view and replay. The core stamps the trail (`app/provenance/`), so it is kept with this off. */
export const feature: Feature = {
  id: 'provenance',
  description: t('Run trail and replay'),
  attach: attachElementKey,
  faces: [{ mode: 'replay', Face: ReplayFace, width: 'w-[50rem]' }],
  views: [{ id: 'provenance', label: t('History'), icon: ICONS.history, keywords: 'runs provenance record log', paletteKey: 'p', View: ProvenanceView }],
};
