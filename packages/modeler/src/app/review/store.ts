/**
 * The version under review: one written into the linked file by something else (an assistant through `studyflow mcp`,
 * another editor), standing on the canvas until the user accepts or discards it. An editor holds one such state
 * (`Editor.review`), which `app/review/commands.ts` writes, the views read (`useReview`), and auto-save stands down for.
 */

/** One element the version adds, changes or removes, as the change list names it. */
export type ReviewChange = {
  id: string;
  kind: 'added' | 'changed' | 'removed';
  /** Its name, else its id. */
  label: string;
  /** Its type's local name: `Task`, `SequenceFlow`, a schema type's. */
  type: string;
  /** What changed on a changed one: the attributes by name, and `drawing` when it moved. */
  what: string[];
};

export type Review = {
  /** The linked file the version came from. */
  file: string;
  /** Its modified time, which the link takes once the version is accepted or discarded. */
  modified: number;
  changes: ReviewChange[];
};

export class ReviewState {
  /** A version is being read in from the file, not yet standing. */
  private taking = false;
  /** The version standing, with what stops the review hearing the study's other changes. */
  private standing?: { review: Review; stopHearing: () => void };
  private readonly listeners = new Set<() => void>();

  /** The version under review, or none. */
  readonly get = (): Review | undefined => this.standing?.review;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** Whether a version is being read in or stands for review: nothing is written meanwhile, to the file or this browser. */
  get busy(): boolean {
    return this.taking || this.standing !== undefined;
  }

  /** A version is being read in: busy from here until it stands, or is let go. */
  take(): void {
    this.taking = true;
    this.tell();
  }

  /** `review` stands; `stopHearing` ends what listens to the study's other changes while it does. */
  stand(review: Review, stopHearing: () => void): void {
    this.taking = false;
    this.standing = { review, stopHearing };
    this.tell();
  }

  /** Stop hearing the study's other changes, with the version still standing: what the review itself does next is not the user's. */
  deafen(): void {
    this.standing?.stopHearing();
  }

  /** The review is over, or the version read in is not taken: no longer busy. */
  clear(): void {
    this.deafen();
    this.taking = false;
    this.standing = undefined;
    this.tell();
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
