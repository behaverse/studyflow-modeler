import { changedOnDisk, readFile } from '@modeler/app/diagram/link';
import { startReview } from '@modeler/app/review/commands';
import type { Editor } from '@modeler/app/editor/port';

/** How often the linked file is looked at while the page is in view. */
const LOOK_MS = 1500;

/** A new modified time must hold for one more look, so a write still under way is not read half done. */
export function attachReviewWatch(modeler: Editor, busy: () => boolean): () => void {
  let looking = false;
  let settling: number | undefined;

  const look = async (): Promise<void> => {
    if (looking || modeler.review.busy || busy() || document.visibilityState !== 'visible') return;
    const { file, state } = modeler.link.get();
    if (!file || state === 'saving' || state === 'blocked') return;
    looking = true;
    try {
      const onDisk = await readFile(file.handle);
      // Asked again after the read: a write of the canvas's own may have landed meanwhile.
      const now = modeler.link.get();
      if (!onDisk || busy() || now.file?.handle !== file.handle || now.state === 'saving' || !changedOnDisk(now.file, onDisk)) {
        settling = undefined;
        return;
      }
      if (settling !== onDisk.lastModified) {
        settling = onDisk.lastModified;
        return;
      }
      settling = undefined;
      await startReview(modeler, onDisk, now.file);
    } finally {
      looking = false;
    }
  };

  const onShown = (): void => { void look(); };
  const timer = window.setInterval(onShown, LOOK_MS);
  window.addEventListener('focus', onShown);
  document.addEventListener('visibilitychange', onShown);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener('focus', onShown);
    document.removeEventListener('visibilitychange', onShown);
  };
}
