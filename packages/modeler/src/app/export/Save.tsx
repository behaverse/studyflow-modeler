import { useState } from 'react';
import { Button } from '@headlessui/react';
import { Choices } from '@modeler/app/ui/Choices';
import { Modal } from '@modeler/app/ui/Modal';
import { Select } from '@modeler/app/ui/Select';
import { useModeler } from '@modeler/app/useModeler';
import { useDiagramName } from '@modeler/app/diagram/useDiagramName';
import { supportsFileSystemAccess } from '@modeler/app/diagram/fileHandle';
import { defaultSaveFormat, saveDiagram, saveFilename } from '@modeler/app/diagram/save';
import {
  exportFormatGroups,
  getExportFormat,
  type ExportFormatId,
} from '@modeler/app/diagram/formats';
import { PrintSizeFields, usePrintSize } from '@modeler/app/export/PrintSizeFields';
import { saveDialog as s } from '@modeler/app/export/styles';
import { useMetamodel } from '@modeler/app/editor/hooks';
import { offered } from '@modeler/app/offered';
import { t } from '@modeler/app/i18n';

/** A placed file or a download, as the browser allows, so the dialog does not ask which. */
const LOCAL = { id: 'local', label: t('Local'), hint: '' };

type Props = {
  isOpen: boolean;
  onClose: () => void;
};

export function SaveDialog({ isOpen, onClose }: Props) {
  const modeler = useModeler();
  const diagramName = useDiagramName(modeler);
  const canSaveToFile = supportsFileSystemAccess();
  const [destination, setDestination] = useState('local');
  const [formatId, setFormatId] = useState<ExportFormatId>(() => defaultSaveFormat(modeler).id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const localAction = canSaveToFile ? t('Save') : t('Download');
  const localHint = canSaveToFile
    ? t('Choose where it goes; edits keep saving there')
    : t('This browser can only put files in the downloads folder');

  const format = getExportFormat(formatId);
  const filename = saveFilename(modeler, diagramName ?? 'diagram', format);

  const size = usePrintSize(modeler, isOpen && formatId === 'tif');
  // A plugin's destination asks what it needs and sends the study itself.
  const { catalog } = useMetamodel(modeler);
  const destinations = offered('destinations', catalog);
  const Panel = destinations.find((option) => option.id === destination)?.Panel;

  async function runLocal() {
    setBusy(true);
    setError(null);
    try {
      // A diagram format also links the file, so later saves go back to it.
      const outcome = await saveDiagram(modeler, { saveAs: true, format: formatId, print: formatId === 'tif' ? size.print : undefined });
      // A closed picker leaves the dialog up, so the user is not sent back through the menu.
      if (outcome !== 'skipped') onClose();
    } catch (err: any) {
      console.error(err);
      setError(err?.message || t('Saving failed. Try a different format, or reload the page.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('Save')} size="sm" testId="save-dialog">
      <div className={s.row}>
        <span className={s.rowLabel}>{t('To')}</span>
        <Choices
          role="toggles"
          label={t('Destination')}
          className={s.segmented}
          itemClassName="flex-1"
          options={[LOCAL, ...destinations].map((option) => ({
            id: option.id,
            label: option.label,
            title: option.id === 'local' ? localHint : option.hint,
            testId: `save-to-${option.id}`,
          }))}
          value={destination}
          onPick={(id) => { setDestination(id); setError(null); }}
        />
      </div>

      {Panel ? <Panel onClose={onClose} /> : (
        <>
          <div className={`${s.row} mt-3`}>
            <label htmlFor="export-format-select" className={s.rowLabel}>{t('Format')}</label>
            <Select
              box={s.selectBox}
              className="w-full"
              id="export-format-select"
              data-testid="export-format"
              value={formatId}
              onChange={(e) => setFormatId(e.target.value as ExportFormatId)}
            >
              {exportFormatGroups().map(([group, formats]) => (
                <optgroup key={group} label={group}>
                  {formats.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.label} ({candidate.extension})
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </div>

          {formatId === 'tif' && size.fields && (
            <div className={`${s.row} mt-3`}>
              <label htmlFor="export-print-width" className={s.rowLabel}>{t('Print')}</label>
              <PrintSizeFields size={size} />
            </div>
          )}

          <div className={s.footer}>
            <span className={s.filename} data-testid="export-filename">{filename}</span>
            <Button type="button" onClick={runLocal} disabled={busy || !size.printable} data-testid="save-submit" className={s.primaryBtn}>
              {busy ? t('Working...') : localAction}
            </Button>
          </div>
          {error && <p className={s.error}>{error}</p>}
        </>
      )}
    </Modal>
  );
}
