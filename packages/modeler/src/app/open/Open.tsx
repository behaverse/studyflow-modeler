import { useState, type DragEvent } from 'react';
import { Modal } from '@modeler/app/ui/Modal';
import { useModeler } from '@modeler/app/useModeler';
import { droppedHandle, openDiagramFile } from '@modeler/app/open/openFile';
import { extensionsOf, importableFormats, openers } from '@modeler/app/diagram/formats';
import { radius } from '@modeler/app/ui/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

const s = {
  drop: `w-full flex flex-col items-center justify-center gap-2 px-6 py-12 ${radius.card}
         border-2 border-dashed transition-colors text-center cursor-pointer
         disabled:cursor-wait focus:outline-none focus:ring-[3px] focus:ring-accent/30`,
  dropIdle: 'border-line-control bg-field hover:border-line-field hover:bg-field-hover',
  dropActive: 'border-accent bg-accent/[0.06]',
  dropIcon: 'text-[2rem] text-ink-subtle',
  dropTitle: `text-sm font-medium text-ink-secondary`,
  /** The extensions it opens, a line under the title. */
  extensions: 'max-w-xs font-mono text-[0.6875rem] text-ink-muted text-balance',
} as const;

/** The extensions the dialog opens, each once, a longer one left out where a shorter one the list has ends it
 * (`.studyflow.svg` where `.svg` is). */
function openedExtensions(): string[] {
  const all = [...new Set([...importableFormats().flatMap(extensionsOf), ...openers().map((opener) => opener.extension)])];
  return all.filter((ext) => !all.some((other) => other !== ext && ext.endsWith(other)));
}

type Props = {
  isOpen: boolean;
  onClose: () => void;
  /** Opens the browser's own picker; owned by the palette, which keeps the fallback `<input>`. */
  onBrowse?: () => void;
};

export function OpenDialog({ isOpen, onClose, onBrowse }: Props) {
  const modeler = useModeler();
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleDrop(e: DragEvent<HTMLButtonElement>) {
    e.preventDefault();
    setOver(false);
    const item = e.dataTransfer.items?.[0];
    const file = e.dataTransfer.files?.[0];
    if (!file) return;

    setBusy(true);
    try {
      // A dropped file can carry a handle in Chromium, which is what makes it savable afterwards.
      const handle = item ? await droppedHandle(item) : undefined;
      if (await openDiagramFile(modeler, file, handle)) onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('Open')} size="sm" testId="open-dialog">
      <button
        type="button"
        data-testid="open-dropzone"
        onClick={onBrowse}
        disabled={busy}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { void handleDrop(e); }}
        className={`${s.drop} ${over ? s.dropActive : s.dropIdle}`}
      >
        <i className={`${busy ? ICONS.spinner + ' animate-spin' : ICONS.folderOpen} ${s.dropIcon}`}></i>
        <span className={s.dropTitle}>
          {busy ? t('Opening...') : t('Drop a file here, or click to browse')}
        </span>
        <span className={s.extensions}>{openedExtensions().join(' ')}</span>
      </button>
    </Modal>
  );
}
