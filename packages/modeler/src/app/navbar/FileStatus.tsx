import { useEffect, useSyncExternalStore } from 'react';
import { CloseButton, Popover, PopoverButton, PopoverPanel } from '@headlessui/react';
import { useModeler } from '@modeler/app/useModeler';
import { performCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';
import { supportsFileSystemAccess } from '@modeler/app/diagram/fileHandle';
import { saveLinkedFile } from '@modeler/app/diagram/save';
import { autoSavable } from '@modeler/app/diagram/formats';
import { getSettings, subscribeSettings } from '@modeler/app/settings/store';
import { APP_NAME } from '@modeler/app/constants';
import { describeFile, type Status } from '@modeler/app/navbar/fileState';
import { fileStatus as s } from '@modeler/app/navbar/styles';
import { FileName } from '@modeler/app/ui/FileName';
import { t } from '@modeler/app/i18n';

const keepsBrowserCopy = () => getSettings().diagramAutoSave === 'local';
const writesToFile = () => getSettings().autoSaveToFile;

/** The status: where the edits go, as an icon, and how far they got, in a word or two. */
function StatusWords({ status }: { status: Status }) {
  return (
    <>
      <i className={`${status.icon} ${s.icon}`} aria-hidden="true" />
      <span className={s.label}>{status.label}</span>
    </>
  );
}

/**
 * The nav bar's title, two lines in every state: the file the study saves into, or Untitled, over where its edits go
 * and how far they got (`app/navbar/fileState.ts` decides which), in its tone when it asks something (a save, a
 * permission, a look at what changed). A click opens the card that holds what to do about it.
 */
export function FileStatus() {
  const modeler = useModeler();
  const link = useSyncExternalStore(modeler.link.subscribe, modeler.link.get);
  const keepsCopy = useSyncExternalStore(subscribeSettings, keepsBrowserCopy);
  const writes = useSyncExternalStore(subscribeSettings, writesToFile);
  const { place, name, status, detail, actions, lastSaved } = describeFile({
    link,
    keepsBrowserCopy: keepsCopy,
    writesToFile: writes,
    formatAutoSaves: !!link.file && autoSavable(link.file.format),
    canPickFiles: supportsFileSystemAccess(),
  });
  const tone = status.tone ? s[status.tone] : '';
  const context = useCommandContext();
  // The card's save is the link's own write, whatever the state calls it; saving elsewhere is Save As.
  const run = { save: () => { void saveLinkedFile(modeler); }, saveAs: () => performCommand(context, 'save-as') };

  // The tab, and the desktop app's window, carry the same title, after the app's name.
  useEffect(() => { document.title = `${name ?? t('Untitled')} — ${APP_NAME}`; }, [name]);

  return (
    <Popover className="flex min-w-0">
      <PopoverButton
        data-testid="file-status"
        data-file-place={place}
        data-file-state={link.file ? link.state : undefined}
        className={s.title}
      >
        <span className={s.name}>{name ? <FileName name={name} truncate /> : t('Untitled')}</span>
        <span className={`${s.status} ${tone || 'text-ink-muted'}`}>
          <StatusWords status={status} />
        </span>
      </PopoverButton>

      <PopoverPanel anchor="bottom" className={s.card} data-testid="file-card">
        <div className={s.cardName}>{name ? <FileName name={name} /> : t('Untitled')}</div>
        <div className={`${s.cardStatus} ${tone || 'text-ink-secondary'}`}>
          <StatusWords status={status} />
        </div>
        {lastSaved && (
          <div className={s.cardText}>
            {t('Last saved {when}', { when: new Date(lastSaved).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) })}
          </div>
        )}
        {detail && <p className={s.cardText}>{detail}</p>}
        {actions.length > 0 && (
          <div className={s.actions}>
            {actions.map((action) => (
              <CloseButton key={action.label} className={action.primary ? s.primary : s.secondary} onClick={run[action.run]}>
                {action.label}
              </CloseButton>
            ))}
          </div>
        )}
      </PopoverPanel>
    </Popover>
  );
}
