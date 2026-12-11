import type { Command } from '@modeler/app/commands/table';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** The simulation's commands: start or stop it, and while it plays, hold it or step it. */
export const SIMULATION_COMMANDS: Command[] = [
  {
    id: 'simulate',
    group: 'Run',
    label: (context) => (context.isSimulating ? t('Stop Simulation') : t('Simulate on the Canvas')),
    icon: (context) => (context.isSimulating ? ICONS.stop : ICONS.simulate),
    run: (context) => context.send({ type: 'ToggleSimulation' }),
  },
  {
    id: 'simulation-pause',
    group: 'Run',
    label: (context) => (context.isPaused ? t('Resume Simulation') : t('Pause Simulation')),
    icon: (context) => (context.isPaused ? ICONS.play : ICONS.pause),
    keys: [{ key: ' ' }],
    when: (context) => context.isSimulating,
    run: (context) => context.send({ type: 'PauseSimulation' }),
  },
  {
    id: 'simulation-step',
    group: 'Run',
    label: t('Step Simulation'),
    icon: ICONS.chevronRight,
    keys: [{ key: 'ArrowRight' }],
    when: (context) => context.isSimulating,
    // A step plays on from a hold: from a running simulation it holds first.
    run: (context) => {
      if (!context.modeler.simulation.isPaused()) context.modeler.simulation.pause();
      return context.send({ type: 'StepSimulation' });
    },
  },
];
