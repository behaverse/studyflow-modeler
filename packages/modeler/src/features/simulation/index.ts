import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { SimulationFace } from '@modeler/features/simulation/SimulationFace';
import { SIMULATION_COMMANDS } from '@modeler/features/simulation/table';

/** A dry run on the canvas, tokens walking the study as a run would. The token engine is the editor's; this gives its controls. */
export const feature: Feature = {
  id: 'simulation',
  description: t('Token simulation'),
  commands: SIMULATION_COMMANDS,
  runs: [{ command: 'simulate' }],
  faces: [{ mode: 'simulation', Face: SimulationFace, width: 'w-[19rem]' }],
};
