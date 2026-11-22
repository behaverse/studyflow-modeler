import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react';
import type { Issue } from '@core/checks';
import { ProblemRows } from '@modeler/app/composer/ProblemRows';
import { composer as s } from '@modeler/app/composer/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** Whether the plan is ready to run: a check when it is, else how many problems, which opens the checklist. */
export function Readiness({ issues }: { issues: Issue[] }) {
  if (issues.length === 0) {
    return (
      <span className={s.ready} title={t('Ready to run')} data-testid="composer-ready">
        <i className={ICONS.check} aria-hidden="true" />
      </span>
    );
  }
  return (
    <Popover className="flex">
      <PopoverButton className={s.problems} title={t('Before you run')} data-testid="composer-problems">
        <i className={ICONS.warning} aria-hidden="true" />
        {issues.length}
      </PopoverButton>
      <PopoverPanel anchor="top start" className={s.problemsCard}>
        {({ close }) => (
          <>
            <div className={s.problemsHeader}>{t('Before you run')}</div>
            <ProblemRows issues={issues} onPick={close} />
          </>
        )}
      </PopoverPanel>
    </Popover>
  );
}
