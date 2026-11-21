import { useEffect } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { executeCommand } from '@modeler/commandBus';
import { isKeyTaken } from '@modeler/composer/keys';
import { composer as s } from '@modeler/composer/styles';
import { ICONS } from '@modeler/icons';
import { useIsSimulationPaused } from '@modeler/simulation/useIsSimulating';

/** A simulation's transport: it plays or holds, steps on from a hold, and stops. Space and → do the same. */
export function PlaybackFace() {
  const modeler = useModeler();
  const paused = useIsSimulationPaused(modeler);
  const togglePause = () => executeCommand(modeler, { type: 'PauseSimulation' });
  const step = () => executeCommand(modeler, { type: 'StepSimulation' });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isKeyTaken(e.target)) return;
      if (e.key === ' ') {
        e.preventDefault();
        void executeCommand(modeler, { type: 'PauseSimulation' });
      } else if (e.key === 'ArrowRight' && modeler.simulation.isPaused()) {
        e.preventDefault();
        void executeCommand(modeler, { type: 'StepSimulation' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modeler]);

  return (
    <>
      <span className={s.label}>
        <i className={ICONS.simulate} aria-hidden="true" />
        {paused ? 'Paused' : 'Simulating'}
      </span>
      <span className="flex-1" />
      <button
        type="button"
        className={s.playPause}
        title={paused ? 'Play (space)' : 'Pause (space)'}
        aria-label={paused ? 'Resume simulation' : 'Pause simulation'}
        onClick={togglePause}
      >
        <i className={paused ? ICONS.play : ICONS.pause} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={s.transport}
        title={paused ? 'Step to where a token arrives next (→)' : 'Pause to step'}
        aria-label="Step simulation"
        disabled={!paused}
        onClick={step}
      >
        <i className={ICONS.chevronRight} aria-hidden="true" />
      </button>
      <button type="button" title="Stop simulation" className={s.stop} onClick={() => executeCommand(modeler, { type: 'ToggleSimulation' })}>
        <i className={ICONS.stop} aria-hidden="true" />
        Stop
      </button>
    </>
  );
}
