import type { Issue } from '@core/checks';
import { BPMN } from '@core/constants';
import { useModeler } from '@modeler/app/useModeler';
import { goToElement } from '@modeler/app/shape/goToElement';
import { composer as s } from '@modeler/app/composer/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** A fix's button, by what it adds. */
const FIX_LABELS: Record<string, string> = { [BPMN.EndEvent]: t('Add End') };

/** Fix appears where the check knows how to mend it (an end after a step that leads nowhere). */
export function ProblemRows({ issues, onPick, onFixed }: { issues: Issue[]; onPick: () => void; onFixed?: () => void }) {
  const modeler = useModeler();
  return issues.map((issue, index) => (
    <div key={`${issue.elementId ?? ''}${index}`} className={s.problem} data-testid="problem">
      <button
        type="button"
        className={s.problemShow}
        onClick={() => {
          onPick();
          if (issue.elementId) goToElement(modeler, issue.elementId);
        }}
      >
        <i className={`${ICONS.warning} ${issue.severity === 'error' ? s.error : s.warning}`} aria-hidden="true" />
        <span>{issue.message}</span>
      </button>
      {issue.fix && (
        <button
          type="button"
          className={s.fix}
          onClick={() => {
            const { append, after } = issue.fix!;
            modeler.canvas.append(after, { type: append });
            onFixed?.();
          }}
        >
          {FIX_LABELS[issue.fix.append] ?? t('Fix')}
        </button>
      )}
    </div>
  ));
}
