/**
 * The views dialog: the app's one dialog frame (`ui/Modal.tsx`), centred, with a tab for each view of the study (the
 * schedule, the checklists, the provenance, the manuscript's figure, and the reporting documents while a skill in use
 * draws one), and the frame's own control to fill the window. A press on a row of a view shows its element on the
 * canvas, which closes the dialog (`views/hooks.ts`).
 */

import { useMemo } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { ChecklistView } from '@modeler/checklist/Checklist';
import { t } from '@modeler/i18n';
import { ManuscriptView } from '@modeler/manuscript/Manuscript';
import { ProvenanceView } from '@modeler/provenance/Provenance';
import { ReportingView } from '@modeler/reporting/Reporting';
import { ScheduleView } from '@modeler/schedule/Schedule';
import { reportingDocuments } from '@modeler/skillModules';
import { Modal } from '@modeler/ui/Modal';
import { VIEWS, closeView, openView, useViews } from '@modeler/views/store';
import { view as s } from '@modeler/views/styles';

export function ViewsDialog() {
  const modeler = useModeler();
  const { open } = useViews();
  const { catalog } = modeler.study.model.metamodel;
  const drawsReports = useMemo(() => reportingDocuments(catalog).length > 0, [catalog]);
  const tabs = VIEWS.filter(({ id }) => id !== 'reporting' || drawsReports);

  return (
    <Modal
      isOpen={open !== null}
      onClose={closeView}
      title={t('Views')}
      size="xl"
      testId="views-dialog"
      tabs={(
        <div className={s.tabs} role="tablist" aria-label={t('Views')}>
          {tabs.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={open === id}
              className={`${s.tab} ${open === id ? s.tabSelected : s.tabIdle}`}
              onClick={() => openView(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    >
      <div className={s.body} role="tabpanel">
        {open === 'schedule' && <ScheduleView />}
        {open === 'checklist' && <ChecklistView />}
        {open === 'provenance' && <ProvenanceView />}
        {open === 'manuscript' && <ManuscriptView />}
        {open === 'reporting' && <ReportingView />}
      </div>
    </Modal>
  );
}
