/** The browser copy keeps the file link beside it (`FileLink.keep`), so a reload never shows a study under a file holding another. */
import { saveDiagram } from '@modeler/app/diagram/save';
import { autoSavable } from '@modeler/app/diagram/formats';
import { clearAutosavedDiagram, copyDigest, markAutosavedDiagram, reportAutosaveFailure, saveAutosavedDiagram } from '@modeler/app/diagram/draft';
import type { LinkedFile } from '@modeler/app/diagram/link';
import { getSettings, subscribeSettings } from '@modeler/app/settings/store';
import type { Editor } from '@modeler/app/editor/port';

const AUTOSAVE_DEBOUNCE_MS = 600;

const localIsOn = () => getSettings().diagramAutoSave === 'local';

/** An image format is rendered from scratch each time, so it waits for a save the user asks for. */
const fileIsOn = (modeler: Editor) => {
  const { file } = modeler.link.get();
  return getSettings().autoSaveToFile && !!file && autoSavable(file.format);
};

/** Writes what the linked file still lacks, where auto-save writes that file. */
export async function writePendingEdits(modeler: Editor): Promise<void> {
  if (fileIsOn(modeler) && modeler.link.dirty) await saveDiagram(modeler, { auto: true });
}

/** Gives a way to keep the browser copy without waiting for the debounce: whether this browser then holds the study as it stands. */
export function attachAutosave(modeler: Editor): () => Promise<boolean> {
  const { study, link } = modeler;
  let timer: number | undefined;
  /** What the browser copy last kept; with nothing new, nothing is written. */
  let kept: { revision: number; digest: string | undefined; file: LinkedFile | null; dirty: boolean } | undefined;
  /** One turn at a time, each reading the study and file as they stand when it starts. */
  let turns: Promise<void> = Promise.resolve();

  // Nothing is written while a version from disk is being read in or awaits review.
  const held = () => modeler.review.busy;

  const keepCopy = async (): Promise<void> => {
    if (held() || !localIsOn()) return;
    // The copy is text alone: restored with its file, a save would drop the pasted images, so such a study keeps no copy.
    if (study.pastedImages().size > 0) {
      clearAutosavedDiagram();
      kept = undefined;
      return;
    }
    const now = { revision: study.revision, file: link.get().file, dirty: link.dirty };
    if (kept?.revision === now.revision) {
      // The copy is current; if the file moved under it, only the link and the copy's mark are kept again.
      if (kept.file === now.file && kept.dirty === now.dirty) return;
      if (kept.digest) await link.keep({ digest: kept.digest, revision: now.revision });
      markAutosavedDiagram(now.dirty);
      kept = { ...now, digest: kept.digest };
      return;
    }
    const xml = await study.toXml();
    if (!xml) return;
    // The link first, then the copy: a reload between the two finds a link naming another copy, and lets it go.
    const digest = await copyDigest(xml);
    if (digest) await link.keep({ digest, revision: now.revision });
    if (saveAutosavedDiagram({ text: xml, changed: now.dirty }) === 'ok') kept = { ...now, digest };
  };

  const flush = async (): Promise<void> => {
    if (held()) return;
    await keepCopy();
    // The debounce keeps a keystroke from becoming a swap file; the landed save keeps the link again (below).
    void writePendingEdits(modeler);
  };

  const take = (turn: () => Promise<void>): Promise<void> => {
    turns = turns.then(turn).catch(reportAutosaveFailure);
    return turns;
  };

  const schedule = () => {
    if (held() || (!localIsOn() && !fileIsOn(modeler))) return;
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => take(flush), AUTOSAVE_DEBOUNCE_MS);
  };
  modeler.review.subscribe(schedule);
  study.on('change', schedule);

  // Nothing is unsaved, or another file is linked: the copy, its mark and the link are kept now, so a reload matches.
  link.subscribe(() => {
    if (link.get().file !== kept?.file || !link.dirty) void take(keepCopy);
  });

  // Turning the local copy off drops it, so a stale study is never restored after the switch is flipped.
  let wasOn = { local: localIsOn(), file: fileIsOn(modeler) };
  subscribeSettings(() => {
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

  return async () => {
    await take(keepCopy);
    return kept?.revision === study.revision;
  };
}
