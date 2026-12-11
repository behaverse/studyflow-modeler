/**
 * What the nav bar says about the file the study saves into: where its edits go, how far they got, and what to do about
 * it. A function of the link and the few settings and browser traits that change the answer, with no DOM, so a unit
 * spec reads every state from a table.
 */
import type { LinkSnapshot } from '@modeler/app/diagram/link';
import { MOD_LABEL } from '@modeler/app/constants';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** Where the study's edits go. */
export type Place =
  /** A file this page writes into: picked, or the one `studyflow ui` serves. */
  | 'disk'
  /** The file an open read without a handle: a save writes a new file of that name. */
  | 'copy'
  /** No file: the copy auto-save keeps in this browser. */
  | 'browser'
  /** No file, and auto-save is off. */
  | 'unsaved';

/** The line under the file's name: an icon for where the edits go, a word or two for how far they got, and a tone
 *  when the state asks something of the person. */
export type Status = { icon: string; label: string; tone?: 'warning' | 'error' };

/** A button on the file card: the explicit save (which also re-asks permission), or the Save dialog. */
export type FileAction = { label: string; run: 'save' | 'saveAs'; primary?: boolean };

export type FileState = {
  place: Place;
  /** The file's name; none while the study is in no file. */
  name?: string;
  /** The nav bar's subtitle, and the card's status line. */
  status: Status;
  /** The card's sentence under the status: an error, or why edits wait. None where the status and the buttons already
   *  say it. */
  detail?: string;
  actions: FileAction[];
  /** When the linked file was last written, by anyone: its `lastModified`. */
  lastSaved?: number;
};

export type FileStateInput = {
  link: LinkSnapshot;
  /** Settings' auto-save keeps a copy in this browser. */
  keepsBrowserCopy: boolean;
  /** Settings' "Write to the opened file". */
  writesToFile: boolean;
  /** The linked file's format is cheap enough to rewrite on every edit (`autoSavable`): not an image. */
  formatAutoSaves: boolean;
  /** The browser has the file pickers, so a save can ask where a file goes. */
  canPickFiles: boolean;
};

function placeOf({ link, keepsBrowserCopy }: FileStateInput): Place {
  if (link.file) return 'disk';
  if (link.opened) return 'copy';
  return keepsBrowserCopy ? 'browser' : 'unsaved';
}

function statusOf({ link, canPickFiles }: FileStateInput, place: Place, writesEachEdit: boolean): Status {
  if (place === 'copy') return { icon: ICONS.download, label: canPickFiles ? t('Opened as a copy') : t('Saves as a download') };
  if (place === 'browser') return { icon: ICONS.browser, label: t('In this browser') };
  if (place === 'unsaved') return { icon: ICONS.warning, label: t('Not saved'), tone: 'warning' };
  switch (link.state) {
    case 'blocked': return { icon: ICONS.lock, label: t('Needs permission'), tone: 'warning' };
    case 'conflict': return { icon: ICONS.warning, label: t('Changed on disk'), tone: 'warning' };
    case 'error': return { icon: ICONS.warning, label: t('Save failed'), tone: 'error' };
    case 'clean': return { icon: ICONS.thisMachine, label: t('Saved') };
    // With every edit written, an unsaved edit is one about to be: only an edit that waits for a save is said.
    default: return { icon: ICONS.thisMachine, label: link.state === 'saving' || writesEachEdit ? t('Saving...') : t('Unsaved changes') };
  }
}

function detailOf({ link, formatAutoSaves }: FileStateInput, place: Place, writesEachEdit: boolean): string | undefined {
  if (place === 'copy' || place === 'browser') return undefined;
  if (place === 'unsaved') return t('Auto-save is off: closing the tab loses it.');
  if (link.state === 'blocked') return t('After a reload, the browser asks again.');
  if (link.state === 'conflict') return link.message;
  if (link.state === 'error') return link.message ? t('The last write failed: {message}', { message: link.message }) : t('The last write failed.');
  if (writesEachEdit) return undefined;
  const key = `${MOD_LABEL}S`;
  return formatAutoSaves
    ? t('Writing to the file is off, so edits wait for {key}.', { key })
    : t('An image waits for {key}.', { key });
}

/** The one save the state calls for, if any. Saving elsewhere is the app menu's Save As. */
function actionsOf({ link, canPickFiles }: FileStateInput, place: Place, writesEachEdit: boolean): FileAction[] {
  // With no file there is no name or format to save as, so the Save dialog asks for both.
  if (place === 'browser' || place === 'unsaved') return [{ label: t('Save...'), run: 'saveAs', primary: true }];
  const actions: FileAction[] = [];
  if (place === 'copy') actions.push({ label: canPickFiles ? t('Save...') : t('Download'), run: 'save', primary: true });
  else if (link.state === 'blocked') actions.push({ label: t('Allow Editing'), run: 'save', primary: true });
  else if (link.state === 'conflict') actions.push({ label: t('Replace the File'), run: 'save', primary: true });
  else if (link.state === 'error') actions.push({ label: t('Try Again'), run: 'save', primary: true });
  else if (link.state === 'dirty' && !writesEachEdit) actions.push({ label: t('Save'), run: 'save', primary: true });
  return actions;
}

export function describeFile(input: FileStateInput): FileState {
  const { link, writesToFile, formatAutoSaves } = input;
  const place = placeOf(input);
  const writesEachEdit = !!link.file && writesToFile && formatAutoSaves;
  return {
    place,
    name: link.file?.name ?? link.opened?.name,
    status: statusOf(input, place, writesEachEdit),
    detail: detailOf(input, place, writesEachEdit),
    actions: actionsOf(input, place, writesEachEdit),
    lastSaved: link.file?.seenModified || undefined,
  };
}
