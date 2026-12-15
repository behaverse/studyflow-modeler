/** A press on a row of a view shows its element on the canvas, which closes the dialog (`app/views/hooks.ts`). */

import { useCommandContext } from '@modeler/app/commands/useCommands';
import { t } from '@modeler/app/i18n';
import { Choices } from '@modeler/app/ui/Choices';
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
        <Choices role="tabs" label={t('Views')} options={tabs} value={open} onPick={openView} />
      )}
    >
      <div className={s.body} role="tabpanel">
        {shown && <shown.View id={shown.id} />}
      </div>
    </Modal>
  );
}
