import { commandHint, performCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';
import { simulation as s } from '@modeler/features/simulation/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** A simulation's transport: it plays or holds, steps on from a hold, and stops. Its keys are the commands' own. */
export function PlaybackFace() {
  const context = useCommandContext();
  const paused = context.isPaused;

  return (
    <>
      <span className={s.label}>
        <i className={ICONS.simulate} aria-hidden="true" />
        {paused ? t('Paused') : t('Simulating')}
      </span>
      <span className="flex-1" />
      <button
        type="button"
        className={s.playPause}
        title={t(paused ? 'Play ({key})' : 'Pause ({key})', { key: commandHint('simulation-pause') ?? '' })}
        aria-label={paused ? t('Resume Simulation') : t('Pause Simulation')}
        onClick={() => performCommand(context, 'simulation-pause')}
      >
        <i className={paused ? ICONS.play : ICONS.pause} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={s.transport}
        title={paused ? t('Step to where a token arrives next ({key})', { key: commandHint('simulation-step') ?? '' }) : t('Pause to step')}
        aria-label={t('Step Simulation')}
        disabled={!paused}
        onClick={() => performCommand(context, 'simulation-step')}
      >
        <i className={ICONS.chevronRight} aria-hidden="true" />
      </button>
      <button type="button" title={t('Stop Simulation')} className={s.stop} onClick={() => performCommand(context, 'simulate')}>
        <i className={ICONS.stop} aria-hidden="true" />
        {t('Stop')}</button>
    </>
  );
}
