import { useEffect, useRef } from 'react';
import { PARTICIPANT } from '@core/runCheck';
import { useModeler } from '@modeler/app/useModeler';
import { ProblemRows } from '@modeler/app/composer/ProblemRows';
import { dismissRunQuestion, giveRunValue, recheckRunQuestion, startRun, useRunQuestion, useRunValues } from '@modeler/features/run/run';
import { concernsOf, refusalsOf, useVerdict, waitsFor } from '@modeler/features/run/verdict';
import { composer as s } from '@modeler/app/composer/styles';
import { run as r } from '@modeler/features/run/styles';
import { t } from '@modeler/app/i18n';

/** Run's card: what stops the run, or the values and problems to see first. It takes Esc, so the selection stays. */
export function RunQuestion() {
  const modeler = useModeler();
  const asked = useRunQuestion();
  const said = useVerdict();
  const values = useRunValues();
  const card = useRef<HTMLFormElement & HTMLDivElement>(null);
  const open = asked !== null;

  useEffect(() => {
    if (!open) return undefined;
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
  }, [open]);

  if (!asked) return null;
  // What stops the run whatever its values are.
  const stops = refusalsOf(said);
  if (stops.length > 0) {
    return (
      <div ref={card} className={r.card} role="dialog" aria-label={t('The runner cannot run this study')} data-testid="run-problems">
        <div className={s.problemsHeader}>{t('The runner cannot run this study')}</div>
        <ProblemRows issues={stops} onPick={dismissRunQuestion} />
      </div>
    );
  }
  const names = waitsFor(said);
  // A study that waits for values is judged by the runner's answer with the card's values, once it gave one.
  const judged = names.length > 0 ? asked.said ?? said : said;
  const refused = refusalsOf(judged);
  const issues = concernsOf(asked.problems, judged);
  const title = names.length > 0
    ? t('This study asks for {count} values', { count: names.length })
    : issues.length === 0 ? t('Ready to run') : t('Before you run');
  const filled = names.every((name) => (values[name] ?? '').trim() !== '');
  const run = () => {
    if (!filled) return;
    void startRun(modeler, Object.fromEntries(names.map((name) => [name, values[name].trim()])));
  };
  return (
    <form
      ref={card}
      className={r.card}
      role="dialog"
      aria-label={title}
      data-testid="run-problems"
      onSubmit={(e) => { e.preventDefault(); run(); }}
    >
      <div className={s.problemsHeader}>{title}</div>
      {names.length > 0 && (
        <div className={r.fields}>
          {names.map((name, index) => (
            <label key={name} className="contents">
              <span className={r.fieldName}>{name}</span>
              {/* The card opens on its first field: what it asks for comes before what it warns of. */}
              <input className={r.fieldInput} value={values[name] ?? ''} placeholder={name === PARTICIPANT ? t('1, 2, 3...') : undefined} autoFocus={index === 0} onChange={(e) => giveRunValue(name, e.target.value)} />
            </label>
          ))}
        </div>
      )}
      {refused.length > 0 && <div className={r.stopped}>{t('The runner cannot run this study')}</div>}
      <ProblemRows issues={refused} onPick={dismissRunQuestion} />
      <ProblemRows issues={issues} onPick={dismissRunQuestion} onFixed={() => recheckRunQuestion(modeler)} />
      <div className={r.footer}>
        <button type="button" className={r.cancel} onClick={dismissRunQuestion}>{t('Cancel')}</button>
        <button type="submit" disabled={!filled} className={r.runAnyway}>{issues.length === 0 ? t('Run') : t('Run Anyway')}</button>
      </div>
    </form>
  );
}
