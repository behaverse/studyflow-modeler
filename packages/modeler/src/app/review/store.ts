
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
  file: string;
  /** Its modified time, which the link takes once the version is accepted or discarded. */
  modified: number;
  /** The canvas held edits the file lacks when it came in, which are under it. */
  overEdits: boolean;
  changes: ReviewChange[];
};

export class ReviewState {
  /** A version is being read in from the file, not yet standing. */
  private taking = false;
  /** The version standing, with what stops the review hearing the study's other changes. */
  private standing?: { review: Review; stopHearing: () => void };
  private readonly listeners = new Set<() => void>();

  readonly get = (): Review | undefined => this.standing?.review;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** Nothing is written meanwhile, to the file or this browser. */
  get busy(): boolean {
    return this.taking || this.standing !== undefined;
  }

  /** Busy from here until it stands, or is let go. */
  take(): void {
    this.taking = true;
    this.tell();
  }

  stand(review: Review, stopHearing: () => void): void {
    this.taking = false;
    this.standing = { review, stopHearing };
    this.tell();
  }

  /** With the version still standing: what the review itself does next is not the user's. */
  deafen(): void {
    this.standing?.stopHearing();
  }

  /** Over, or the version read in is not taken. */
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
