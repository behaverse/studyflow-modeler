/**
 * Auto-save, to two destinations that answer different questions: the copy in this browser is
 * "can I close the tab and come back", the write-through to disk is "is my file up to date". They
 * are independently switchable and share one debounce, because they are triggered by the same edit.
 *
 * The copy is kept with the link to the file (`FileLink.keep`), which says how the file stands to that copy, and a
 * page loaded again picks the link up only with the copy it speaks of. So it never shows a study under a file that
 * holds another, marked saved, for its next edit to write over.
 */
import { executeCommand } from '@modeler/app/editor/bus';
import { autoSavable } from '@modeler/app/diagram/formats';
import { clearAutosavedDiagram, copyDigest, reportAutosaveFailure, saveAutosavedDiagram } from '@modeler/app/diagram/draft';
import type { LinkedFile } from '@modeler/app/diagram/link';
import { getSettings, subscribeSettings } from '@modeler/app/settings/store';
import type { Editor } from '@modeler/app/editor/port';

const AUTOSAVE_DEBOUNCE_MS = 600;

/** The copy in this browser, which survives a reload. */
const localIsOn = () => getSettings().diagramAutoSave === 'local';

/**
 * The write-through to disk. Needs a linked file, and one cheap enough to rewrite on every edit: an image is
 * rendered from scratch each time, so it waits for a save the user asked for.
 */
const fileIsOn = (modeler: Editor) => {
  const { file } = modeler.link.get();
  return getSettings().autoSaveToFile && !!file && autoSavable(file.format);
};

export function attachAutosave(modeler: Editor): () => void {
  const { study, link } = modeler;
  let timer: number | undefined;
  /** What the copy in this browser was last kept of, and how the file stood to it: with nothing new, nothing is written. */
  let kept: { revision: number; digest: string | undefined; file: LinkedFile | null; dirty: boolean } | undefined;
  /** One turn at a time, each taking the study and its file as they stand when it starts. */
  let turns: Promise<void> = Promise.resolve();

  // While a version the user has not taken yet is read in or stands on the canvas (`app/review/`), nothing is written, to
  // the file or this browser; once it is settled, what the canvas holds by then is, as after any edit.
  const held = () => modeler.review.busy;

  /** Keep the copy in this browser, and with it the link, as the file stands to this copy. */
  const keepCopy = async (): Promise<void> => {
    if (held() || !localIsOn()) return;
    // The copy holds the study's text alone. Restored with its linked file, a save would write that file without the
    // pasted images, so a study holding any keeps no copy here.
    if (study.pastedImages().size > 0) {
      clearAutosavedDiagram();
      kept = undefined;
      return;
    }
    const now = { revision: study.revision, file: link.get().file, dirty: link.dirty };
    if (kept?.revision === now.revision) {
      // The copy kept is of the study as it stands. Where the file moved under it, the link alone is kept again.
      if (kept.file === now.file && kept.dirty === now.dirty) return;
      if (kept.digest) await link.keep({ digest: kept.digest, revision: now.revision });
      kept = { ...now, digest: kept.digest };
      return;
    }
    const xml = await study.toXml();
    if (!xml) return;
    // The link first, then at once the copy it speaks of: the two change together but for an instant, and a page
    // loaded again in that instant finds a link that speaks of another copy, and lets it go.
    const digest = await copyDigest(xml);
    if (digest) await link.keep({ digest, revision: now.revision });
    if (saveAutosavedDiagram(xml) === 'ok') kept = { ...now, digest };
  };

  /** A turn of auto-save: the copy, which waits for no file, then the file. */
  const flush = async (): Promise<void> => {
    if (held()) return;
    await keepCopy();
    // Only edits made since the last write are worth a file write; the link takes one write at a time, and the
    // debounce is what keeps a keystroke from becoming a swap file. Once it lands the link is kept again (below).
    if (fileIsOn(modeler) && link.dirty) void executeCommand(modeler, { type: 'SaveDiagram', auto: true });
  };

  const take = (turn: () => Promise<void>): void => {
    turns = turns.then(turn).catch(reportAutosaveFailure);
  };

  const schedule = () => {
    if (held() || (!localIsOn() && !fileIsOn(modeler))) return;
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => take(flush), AUTOSAVE_DEBOUNCE_MS);
  };
  const stopHearingReview = modeler.review.subscribe(schedule);

  const stopHearingStudy = study.on('change', schedule);

  // The file moved under the copy (a save landed, a version was taken from it, another file was linked): what is kept
  // is kept again at once, the link as the file stands to the copy now, so a page loaded again right after a save
  // comes back as the file is. Nothing is written into the file for it: that waits for an edit.
  const stopHearingLink = link.subscribe(() => {
    if (link.get().file !== kept?.file) take(keepCopy);
  });

  // Turning either destination on has to arm the timer; turning the local copy off also drops
  // the entry, so a stale diagram is never restored from a switch the user has since flipped.
  let wasOn = { local: localIsOn(), file: fileIsOn(modeler) };
  const unsub = subscribeSettings(() => {
    const isOn = { local: localIsOn(), file: fileIsOn(modeler) };
    if (isOn.local === wasOn.local && isOn.file === wasOn.file) return;
    const droppedLocal = wasOn.local && !isOn.local;
    wasOn = isOn;
    if (droppedLocal) {
      clearAutosavedDiagram();
      kept = undefined;
    }
    if (isOn.local || isOn.file) schedule();
    else if (timer) window.clearTimeout(timer);
  });

  return () => {
    stopHearingReview();
    stopHearingStudy();
    stopHearingLink();
    unsub();
    if (timer) window.clearTimeout(timer);
  };
}
