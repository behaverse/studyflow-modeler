import { commandHint, performCommand } from '@modeler/commands/table';
import { useCommandContext } from '@modeler/commands/useCommands';
import { composer as s } from '@modeler/composer/styles';
import { ICONS } from '@modeler/icons';

/** A simulation's transport: it plays or holds, steps on from a hold, and stops. Its keys are the commands' own. */
export function PlaybackFace() {
  const context = useCommandContext();
  const paused = context.isPaused;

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
        title={`${paused ? 'Play' : 'Pause'} (${commandHint('simulation-pause')})`}
        aria-label={paused ? 'Resume simulation' : 'Pause simulation'}
        onClick={() => performCommand(context, 'simulation-pause')}
      >
        <i className={paused ? ICONS.play : ICONS.pause} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={s.transport}
        title={paused ? `Step to where a token arrives next (${commandHint('simulation-step')})` : 'Pause to step'}
        aria-label="Step simulation"
        disabled={!paused}
        onClick={() => performCommand(context, 'simulation-step')}
      >
        <i className={ICONS.chevronRight} aria-hidden="true" />
      </button>
      <button type="button" title="Stop simulation" className={s.stop} onClick={() => performCommand(context, 'simulate')}>
        <i className={ICONS.stop} aria-hidden="true" />
        Stop</button>
    </>
  );
}
