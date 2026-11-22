/**
 * Review: a version something else wrote into the linked file comes onto the canvas as one edit, read-only and marked
 * (what it added, what it changed), until the user accepts it, which keeps that edit as one undo step, or discards it,
 * which takes it back and lets the next save write the canvas's version over it.
 */
import { Study, type ChangedIds } from '@canvas/index.ts';
import { isTyping } from '@modeler/app/keys';
import { notify } from '@modeler/app/noticeStore';
import type { LinkedFile } from '@modeler/app/diagram/link';
import { describeChanges } from '@modeler/app/review/changes';
import type { Review } from '@modeler/app/review/store';
import type { Editor } from '@modeler/app/editor/port';
import { studyText } from '@modeler/app/open/decode';
import { t } from '@modeler/app/i18n';

/** The canvas's marks for the version's elements: `sf-mark-review-added`, `sf-mark-review-changed` (modeler.css). */
const MARKS = { added: 'review-added', changed: 'review-changed' } as const;

function mark(modeler: Editor, review: Review, on: boolean): void {
  for (const kind of ['added', 'changed'] as const) {
    modeler.canvas.mark(review.changes.filter((change) => change.kind === kind).map((change) => change.id), MARKS[kind], on);
  }
}

/** The review is over, however it ended: the marks go, the canvas edits again, and auto-save writes what stands. */
function end(modeler: Editor, review: Review, link: { inSync: boolean } | undefined): void {
  mark(modeler, review, false);
  modeler.canvas.setEditable(true);
  if (link) modeler.link.diskVersion(review.modified, link);
  modeler.review.clear();
}

/**
 * Bring the version in `onDisk`, the linked file `file` as something else wrote it, onto the canvas for review. A
 * version that differs in nothing from the canvas's is taken quietly; one that cannot be read is said, and passed by.
 */
export async function startReview(modeler: Editor, onDisk: File, file: LinkedFile): Promise<void> {
  if (modeler.review.busy) return;
  const { study } = modeler;
  let ids: ChangedIds;
  let before: Study;
  // Auto-save stands down from here: the version is not the canvas's to write until it is taken.
  modeler.review.take();
  // A field being typed in commits when it loses the focus: let it commit now, under the version, rather than on top of
  // it once the review hides the inspector.
  const field = document.activeElement as HTMLElement | null;
  if (field && isTyping(field)) {
    field.blur();
    await Promise.resolve();
  }
  try {
    const text = studyText(study.model.metamodel, file.name, await onDisk.arrayBuffer());
    // The version standing now, kept to read what the new one changed of it.
    before = await Study.open(study.toYaml(), { metamodel: study.model.metamodel });
    const adopted = await study.adopt(text);
    if (!adopted.ok) throw new Error(adopted.reason);
    ids = adopted;
  } catch (err) {
    // Passed by: the link moves on to it, so it is not read again, and the next save writes the canvas's version.
    modeler.link.diskVersion(onDisk.lastModified, { inSync: false });
    modeler.review.clear();
    notify('error', t('{name} changed on disk, but it could not be read: {reason}', { name: file.name, reason: err instanceof Error ? err.message : String(err) }));
    return;
  }

  const changes = describeChanges(ids, before, study);
  if (changes.length === 0) {
    modeler.link.diskVersion(onDisk.lastModified, { inSync: true });
    modeler.review.clear();
    return;
  }

  const review: Review = { file: file.name, modified: onDisk.lastModified, changes };
  // The canvas holds the file's version while it is looked at: the edit that brought it is none the file lacks.
  modeler.link.diskVersion(onDisk.lastModified, { inSync: true });
  modeler.canvas.select([]);
  modeler.canvas.setEditable(false);
  mark(modeler, review, true);
  // While it stands: an undo takes the version back, as Discard does; an edit (a command from the palette, say) builds on
  // it, so takes it, and the file is then behind; another study opened ends it.
  modeler.review.stand(review, study.on('change', ({ cause }) => {
    end(modeler, review, cause === 'load' ? undefined : { inSync: false });
  }));
}

export type AcceptReviewCommand = { type: 'AcceptReview' };

/** Keep the version under review: the edit that brought it stays, one undo step, and the canvas matches the file. */
export function runAcceptReview(modeler: Editor, _command: AcceptReviewCommand): void {
  const review = modeler.review.get();
  if (review) end(modeler, review, { inSync: true });
}

export type DiscardReviewCommand = { type: 'DiscardReview' };

/** Turn the version under review down: the canvas goes back to its own, which the next save writes into the file. */
export function runDiscardReview(modeler: Editor, _command: DiscardReviewCommand): void {
  const review = modeler.review.get();
  if (!review) return;
  // The review stops hearing the study first: the undo that takes its edit back is its own, not the user's.
  modeler.review.deafen();
  modeler.study.undo();
  end(modeler, review, { inSync: false });
}
