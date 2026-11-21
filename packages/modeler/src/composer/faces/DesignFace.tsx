import type { Issue } from '@core/checks';
import { useModeler } from '@modeler/app/useModeler';
import { executeCommand } from '@modeler/commandBus';
import { Prompt } from '@modeler/composer/Prompt';
import { Readiness } from '@modeler/composer/Readiness';
import { pressRun } from '@modeler/composer/run';
import { SelectionChip } from '@modeler/composer/SelectionChip';
import { composer as s } from '@modeler/composer/styles';
import { ICONS } from '@modeler/icons';
import { toggleViews, useViews } from '@modeler/views/store';

/**
 * The composer's face while designing, the `design` face and the `selection` one: whether the plan is ready to run,
 * the selection as the commands' context while there is one, the commands, the views' drawer, and the ways to simulate
 * or run.
 */
export function DesignFace({ issues, selection }: { issues: Issue[]; selection: readonly string[] }) {
  const modeler = useModeler();
  const views = useViews();
  return (
    <>
      <Readiness issues={issues} />
      {selection.length > 0 && <SelectionChip ids={selection} />}
      <Prompt />
      <button type="button" title="Views" aria-label="Views" aria-pressed={!!views.open} className={s.views} onClick={toggleViews}>
        <i className={ICONS.views} aria-hidden="true" />
      </button>
      <button type="button" title="Simulate the study" aria-label="Simulate" className={s.play} onClick={() => executeCommand(modeler, { type: 'ToggleSimulation' })}>
        <i className={ICONS.play} aria-hidden="true" />
      </button>
      {/* Run: one press wherever it is pressed (`composer/run.ts`), which asks first when the plan has problems. */}
      <button type="button" title="Open this study in the runner" className={s.run} onClick={() => pressRun(modeler)}>
        Run
        <i className={ICONS.openOut} aria-hidden="true" />
      </button>
    </>
  );
}
