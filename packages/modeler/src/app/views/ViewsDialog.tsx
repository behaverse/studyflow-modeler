/**
 * The views dialog: the app's one dialog frame (`app/ui/Modal.tsx`), centred, with a tab for each view the features
 * give (the schedule, the checklists, the provenance, the manuscript's figure, and each reporting document a plugin in
 * use draws), and the frame's own control to fill the window. A press on a row of a view shows its element
 * on the canvas, which closes the dialog (`app/views/hooks.ts`).
 */

import { useCommandContext } from '@modeler/app/commands/useCommands';
import { t } from '@modeler/app/i18n';
import { Modal } from '@modeler/app/ui/Modal';
import { closeView, openView, useViews, viewsOffered } from '@modeler/app/views/store';
import { view as s } from '@modeler/app/views/styles';

export function ViewsDialog() {
  const { open } = useViews();
  const tabs = viewsOffered(useCommandContext());
  const shown = tabs.find((view) => view.id === open);

  return (
    <Modal
      isOpen={open !== null}
      onClose={closeView}
      title={t('Views')}
      size="xl"
      maximizable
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
        {shown && <shown.View id={shown.id} />}
      </div>
    </Modal>
  );
}
