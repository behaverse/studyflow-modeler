import { useMemo, useState, type FormEvent } from 'react';
import { withTask, withTaskChecked } from '@core/document';
import { useModeler } from '@modeler/app/useModeler';
import { collectChecklistGroups } from '@modeler/features/checklist/groups';
import { executeCommand } from '@modeler/app/editor/bus';
import { elementLabel } from '@modeler/app/elementLabel';
import { useRevision, useSelection } from '@modeler/app/editor/hooks';
import { dialog as d, textField } from '@modeler/app/ui/styles';
import { showElement } from '@modeler/app/views/hooks';
import { view as v } from '@modeler/app/views/styles';
import { t } from '@modeler/app/i18n';

/**
 * The checklists, a tab of the views dialog: every element's, and how much of it is done. A tick checks an
 * item off in the study, and a new item goes on the selected element's list (the study's while nothing is selected).
 * The lists are one column, read top to bottom. The selection's list is marked, and a press on a list's name shows
 * its element on the canvas.
 */
export function ChecklistView() {
  const modeler = useModeler();
  const version = useRevision(modeler);
  const selection = useSelection(modeler);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` stands in for the study
  const groups = useMemo(() => collectChecklistGroups(modeler), [modeler, version]);
  const [draft, setDraft] = useState('');

  const { model } = modeler.study;
  const selected = selection.length === 1 ? modeler.study.get(selection[0]) : undefined;
  const target = (selected?.kind === 'label' ? selected.owner : selected?.id) ?? modeler.study.root.id;
  const targetRecord = modeler.study.get(target);
  const targetName = elementLabel(model.get(target)?.name, targetRecord?.extension ?? targetRecord?.type ?? target);
  const textOf = (id: string): string => {
    const element = model.get(id);
    const value = element && model.attribute(element, 'checklist');
    return typeof value === 'string' ? value : '';
  };
  const write = (id: string, value: string) =>
    executeCommand(modeler, { type: 'UpdateAttribute', element: { id }, attributeName: 'studyflow:checklist', value });

  const boxes = groups.flatMap((group) => group.items.filter((item) => item.isCheckbox));
  const done = boxes.filter((item) => item.checked).length;
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    void write(target, withTask(textOf(target), draft));
    setDraft('');
  };

  return (
    <>
      <div className={v.bar}>
        {boxes.length > 0 ? <span>{t('{done} of {total} done', { done: <strong>{done}</strong>, total: boxes.length })}</span> : <span>{t('No checklists yet.')}</span>}
        <form className="ml-auto" onSubmit={add}>
          <input
            className={`${textField.input} h-7 w-64 max-w-full text-xs`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t('Add an item to {targetName}', { targetName })}
            aria-label={t('New checklist item')}
          />
        </form>
      </div>
      {groups.length > 0 && (
        <ul className="flex flex-col gap-2">
          {groups.map((group) => {
            let box = -1;
            return (
              <li key={group.id} className={`-mx-1.5 rounded-md p-1.5 ${selection.includes(group.id) ? v.selected : ''}`}>
                <button type="button" className="flex items-baseline justify-between gap-3 w-full pb-2 text-left cursor-pointer" onClick={() => showElement(modeler, group.id)}>
                  <span className="text-sm font-semibold text-ink-strong">{group.label}</span>
                  {group.type && <span className="shrink-0 text-[0.6875rem] text-ink-muted">{group.type}</span>}
                </button>
                <ul className="space-y-1.5">
                  {group.items.map((item, index) => {
                    const at = item.isCheckbox ? ++box : -1;
                    return (
                      <li key={index} className="flex items-start gap-2 text-sm text-ink">
                        {item.isCheckbox ? (
                          <input
                            type="checkbox"
                            checked={item.checked}
                            onChange={(event) => { void write(group.id, withTaskChecked(textOf(group.id), at, event.target.checked)); }}
                            className={`mt-[3px] ${d.checkbox}`}
                            aria-label={item.text}
                          />
                        ) : (
                          <span className="mt-px text-ink-faint" aria-hidden="true">•</span>
                        )}
                        <span className={item.isCheckbox && item.checked ? `line-through text-ink-muted` : ''}>{item.text}</span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
