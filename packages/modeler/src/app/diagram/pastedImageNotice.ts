import { isPastedImage } from '@core/model/pastedImages';
import { notify } from '@modeler/app/noticeStore';
import { keepsPastedImages } from '@modeler/app/diagram/formats';
import { defaultSaveFormat } from '@modeler/app/diagram/save';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';

/** Said as the image lands: auto-save writes the file silently, so waiting for a save could be waiting until the image is gone. */
export function attachPastedImageNotice(modeler: Editor): () => void {
  return modeler.study.on('change', ({ cause, added }) => {
    if (cause !== 'edit' || keepsPastedImages(defaultSaveFormat(modeler)) || !added.some((id) => isPastedImage(modeler.study.element(id)))) return;
    notify('info', t('Only a .studyflow.png keeps a pasted image: use "Save As..." and choose PNG to keep this one.'));
  });
}
