import type { Issue } from '@core/checks';
import { performCommand } from '@modeler/commands/table';
import { useCommandContext } from '@modeler/commands/useCommands';
import { Prompt } from '@modeler/composer/Prompt';
import { Readiness } from '@modeler/composer/Readiness';
import { SelectionChip } from '@modeler/composer/SelectionChip';
import { composer as s } from '@modeler/composer/styles';
import { ICONS } from '@modeler/icons';
import { toggleViews, useViews } from '@modeler/views/store';
import { t } from '@modeler/i18n';

/**
 * The composer's face while designing, the `design` face and the `selection` one: whether the plan is ready to run,
 * the selection as the commands' context while there is one, the commands, the views' drawer, and the ways to simulate
 * or run.
 */
export function DesignFace({ issues, selection }: { issues: Issue[]; selection: readonly string[] }) {
  const context = useCommandContext();
  const views = useViews();
  return (
    <>
      <Readiness issues={issues} />
      {selection.length > 0 && <SelectionChip ids={selection} />}
      <Prompt />
      <button type="button" title={t('Views')} aria-label={t('Views')} aria-pressed={!!views.open} className={s.views} onClick={toggleViews}>
        <i className={ICONS.views} aria-hidden="true" />
      </button>
      <button type="button" title={t('Simulate the study')} aria-label={t('Simulate')} className={s.play} onClick={() => performCommand(context, 'simulate')}>
        <i className={ICONS.play} aria-hidden="true" />
      </button>
      {/* Run: one press wherever it is pressed (`composer/run.ts`), which asks first when the plan has problems. */}
      <button type="button" title={t('Open this study in the runner')} className={s.run} onClick={() => performCommand(context, 'run')}>
        {t('Run')}<i className={ICONS.openOut} aria-hidden="true" />
      </button>
    </>
  );
}
