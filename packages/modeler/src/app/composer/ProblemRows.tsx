import type { Issue } from '@core/checks';
import { BPMN } from '@core/constants';
import { useModeler } from '@modeler/app/useModeler';
import { executeCommand } from '@modeler/app/editor/bus';
import { composer as s } from '@modeler/app/composer/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** A fix's button, by what it adds. */
const FIX_LABELS: Record<string, string> = { [BPMN.EndEvent]: 'Add end' };

/**
 * The checklist's rows, what the checks found: a press on one shows its element, and Fix mends it where its check
 * knows how (an end after a step that leads nowhere). `onPick` closes the card; `onFixed` follows a fix.
 */
export function ProblemRows({ issues, onPick, onFixed }: { issues: Issue[]; onPick: () => void; onFixed?: () => void }) {
  const modeler = useModeler();
  return issues.map((issue, index) => (
    <div key={`${issue.elementId ?? ''}${index}`} className={s.problem} data-testid="problem">
      <button
        type="button"
        className={s.problemShow}
        title={issue.message}
        onClick={() => {
          onPick();
          if (issue.elementId) void executeCommand(modeler, { type: 'GoToElement', id: issue.elementId });
        }}
      >
        <i className={`${ICONS.warning} ${issue.severity === 'error' ? s.error : s.warning}`} aria-hidden="true" />
        <span className={s.problemText}>{issue.message}</span>
      </button>
      {issue.fix && (
        <button
          type="button"
          className={s.fix}
          onClick={() => {
            const { append, after } = issue.fix!;
            void executeCommand(modeler, { type: 'AppendElement', from: after, bpmnType: append });
            onFixed?.();
          }}
        >
          {FIX_LABELS[issue.fix.append] ?? t('Fix')}
        </button>
      )}
    </div>
  ));
}
