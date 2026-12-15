import type { Command } from '@modeler/app/commands/table';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

export const SIMULATION_COMMANDS: Command[] = [
  {
    id: 'simulate',
    group: 'Run',
    label: (context) => (context.isSimulating ? t('Stop Simulation') : t('Simulate on the Canvas')),
    icon: (context) => (context.isSimulating ? ICONS.stop : ICONS.simulate),
    run: ({ modeler }) => modeler.simulation.toggle(),
  },
  {
    id: 'simulation-pause',
    group: 'Run',
    label: (context) => (context.isPaused ? t('Resume Simulation') : t('Pause Simulation')),
    icon: (context) => (context.isPaused ? ICONS.play : ICONS.pause),
    keys: [{ key: ' ' }],
    when: (context) => context.isSimulating,
    run: ({ modeler: { simulation } }) => (simulation.isPaused() ? simulation.resume() : simulation.pause()),
  },
  {
    id: 'simulation-step',
    group: 'Run',
    label: t('Step Simulation'),
    icon: ICONS.chevronRight,
    keys: [{ key: 'ArrowRight' }],
    when: (context) => context.isSimulating,
    // A step runs until the next token reaches an element.
    run: ({ modeler: { simulation } }) => {
      if (!simulation.isPaused()) simulation.pause();
      simulation.step();
    },
  },
];
