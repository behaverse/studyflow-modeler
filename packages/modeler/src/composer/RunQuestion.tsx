import { useEffect, useRef } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { ProblemRows } from '@modeler/composer/ProblemRows';
import { dismissRunQuestion, recheckRunQuestion, startRun, useRunQuestion } from '@modeler/composer/run';
import { composer as s } from '@modeler/composer/styles';

/**
 * Run's question, over the composer's right end, whichever face it shows: the checklist, then Cancel or Run anyway.
 * A fix reads the checks again, so a plan fixed in the card can run from it. It goes on a press outside it or on Esc,
 * which it takes, so the selection stays.
 */
export function RunQuestion() {
  const modeler = useModeler();
  const issues = useRunQuestion();
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!issues) return undefined;
    const onDown = (e: PointerEvent) => { if (!card.current?.contains(e.target as Node)) dismissRunQuestion(); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      dismissRunQuestion();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [issues]);

  if (!issues) return null;
  const ready = issues.length === 0;
  return (
    <div ref={card} className={s.runCard} role="dialog" aria-label="Before you run" data-testid="run-problems">
      <div className={s.problemsHeader}>{ready ? 'Ready to run' : 'Before you run'}</div>
      <ProblemRows issues={issues} onPick={dismissRunQuestion} onFixed={() => recheckRunQuestion(modeler)} />
      <div className={s.problemsFooter}>
        <button type="button" className={s.cancel} onClick={dismissRunQuestion}>Cancel</button>
        <button type="button" className={s.runAnyway} onClick={() => { void startRun(modeler); }}>{ready ? 'Run' : 'Run anyway'}</button>
      </div>
    </div>
  );
}
