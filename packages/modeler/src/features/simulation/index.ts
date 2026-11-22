import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { PlaybackFace } from '@modeler/features/simulation/PlaybackFace';
import { SimulateButton } from '@modeler/features/simulation/SimulateButton';
import { SIMULATION_COMMANDS } from '@modeler/features/simulation/table';

/**
 * The simulation: a dry run on the canvas, the tokens walking the study as a run would, held or stepped at will. The
 * token engine is the editor's (`editor.simulation`); this is the way to run it: its commands, the design face's
 * Simulate, and the composer's transport while it plays.
 */
export const feature: Feature = {
  id: 'simulation',
  label: t('Simulation'),
  description: t('Dry runs on the canvas: tokens walk the study, held or stepped at will.'),
  commands: SIMULATION_COMMANDS,
  panels: [{ slot: 'design', Panel: SimulateButton }],
  faces: [{ mode: 'simulation', Face: PlaybackFace, width: 'w-[19rem]' }],
};

export * as bus from '@modeler/features/simulation/commands';
