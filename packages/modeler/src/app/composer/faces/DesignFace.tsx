import type { Issue } from '@core/checks';
import { performCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';
import { Prompt } from '@modeler/app/composer/Prompt';
import { Readiness } from '@modeler/app/composer/Readiness';
import { SelectionChip } from '@modeler/app/composer/SelectionChip';
import { composer as s } from '@modeler/app/composer/styles';
import { ICONS } from '@modeler/app/icons';
import { toggleViews, useViews, viewsOffered } from '@modeler/app/views/store';
import { t } from '@modeler/app/i18n';

/**
 * The composer's face while designing, the `design` face and the `selection` one: whether the plan is ready to run,
 * the selection as the commands' context while there is one, the commands, the views, and the ways to simulate
 * or run.
 */
export function DesignFace({ issues, selection }: { issues: Issue[]; selection: readonly string[] }) {
  const context = useCommandContext();
  const views = useViews();
  const offered = viewsOffered(context);
  return (
    <>
      <Readiness issues={issues} />
      {selection.length > 0 && <SelectionChip ids={selection} />}
      <Prompt />
      {/* The views the features give; none, and there is nothing to toggle. */}
      {offered.length > 0 && (
        <button type="button" title={t('Views')} aria-label={t('Views')} aria-pressed={!!views.open} className={s.views} onClick={() => toggleViews(offered)}>
          <i className={ICONS.views} aria-hidden="true" />
        </button>
      )}
      <button type="button" title={t('Simulate the study')} aria-label={t('Simulate')} className={s.play} onClick={() => performCommand(context, 'simulate')}>
        <i className={ICONS.play} aria-hidden="true" />
      </button>
      {/* Run: one press wherever it is pressed (`features/run/run.ts`), which asks first when the plan has problems. */}
      <button type="button" title={t('Open this study in the runner')} className={s.run} onClick={() => performCommand(context, 'run')}>
        {t('Run')}<i className={ICONS.openOut} aria-hidden="true" />
      </button>
    </>
  );
}
