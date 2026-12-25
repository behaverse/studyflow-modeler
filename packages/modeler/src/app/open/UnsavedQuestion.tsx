import { useState } from 'react';
import { Description } from '@headlessui/react';
import { getDiagramName } from '@modeler/app/diagram/name';
import { defaultSaveFormat, saveDiagram, saveLinkedFile } from '@modeler/app/diagram/save';
import { leavesPastedImagesOut } from '@modeler/app/export/commands';
import { Modal } from '@modeler/app/ui/Modal';
import { dialog as d } from '@modeler/app/ui/styles';
import { useModeler } from '@modeler/app/useModeler';
import { t } from '@modeler/app/i18n';

/** It stands over whatever dialog opens the other study. Escape, a click beside it and its X are Cancel. */
export function UnsavedQuestion({ answer }: { answer: (mayReplace: boolean) => void }) {
  const modeler = useModeler();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** As ⌘S saves it, but a study in no file is asked only where it goes. */
  async function save() {
    setBusy(true);
    setError(null);
    try {
      // A format that drops the pasted images would lose them for good: nothing else of the study is left to take them from.
      const dropsImages = leavesPastedImagesOut(modeler, defaultSaveFormat(modeler));
      if (dropsImages && (await saveDiagram(modeler, { saveAs: true, format: 'png' })) === 'skipped') return;
      if (!dropsImages && !(await saveLinkedFile(modeler))) await saveDiagram(modeler);
      // Still unsaved after a closed picker or a write that failed: the question stays.
      if (!modeler.link.dirty) answer(true);
    } catch (err: any) {
      console.error(err);
      setError(err?.message || t('Saving failed.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={() => answer(false)}
      title={t('Save your changes first?')}
      size="sm"
      testId="unsaved-question"
      footer={(
        <>
          <button type="button" className={d.secondaryBtn} onClick={() => answer(false)}>{t('Cancel')}</button>
          <button type="button" className={d.secondaryBtn} disabled={busy} onClick={() => answer(true)}>{t('Don\'t Save')}</button>
          <button type="button" className={d.primaryBtn} disabled={busy} autoFocus onClick={() => void save()}>{t('Save...')}</button>
        </>
      )}
    >
      <Description className="text-sm text-ink-secondary break-words">
        {t('{name} has changes that are not saved in a file. They are lost when another study opens in its place.', { name: getDiagramName(modeler) || t('Untitled') })}
      </Description>
      {error && <p className={`${d.error} mt-2`}>{error}</p>}
    </Modal>
  );
}
