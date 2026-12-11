import type { Issue } from '@core/checks';
import { useCommandContext } from '@modeler/app/commands/useCommands';
import { Problems } from '@modeler/app/composer/Problems';
import { Prompt } from '@modeler/app/composer/Prompt';
import { RunButton } from '@modeler/app/composer/RunButton';
import { SelectionChip } from '@modeler/app/composer/SelectionChip';
import { Slot } from '@modeler/app/Slot';
import { composer as s } from '@modeler/app/composer/styles';
import { ICONS } from '@modeler/app/icons';
import { toggleViews, useViews, viewsOffered } from '@modeler/app/views/store';
import { t } from '@modeler/app/i18n';

/**
 * The composer's face while designing, the `design` face and the `selection` one: the plan's problems while it has
 * some, the selection as the commands' context while there is one, the commands, the views, what the features place
 * here, and Run, which offers each way the features run the study.
 */
export function DesignFace({ issues, selection }: { issues: Issue[]; selection: readonly string[] }) {
  const context = useCommandContext();
  const views = useViews();
  const offered = viewsOffered(context);
  return (
    <>
      <Problems issues={issues} />
      {selection.length > 0 && <SelectionChip ids={selection} />}
      <Prompt />
      {/* The views the features give; none, and there is nothing to toggle. */}
      {offered.length > 0 && (
        <button type="button" title={t('Views')} aria-label={t('Views')} aria-pressed={!!views.open} className={s.views} onClick={() => toggleViews(offered)}>
          <i className={ICONS.views} aria-hidden="true" />
        </button>
      )}
      <Slot name="design" />
      <RunButton />
    </>
  );
}
