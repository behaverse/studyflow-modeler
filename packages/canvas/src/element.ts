/** Built on the package's index alone (lint-enforced), so it needs nothing a host could not have. It draws in its light DOM: give it a size. */

import { Canvas, Study, type CanvasOptions, type OpenOptions } from './index.ts';

export class StudyflowCanvasElement extends HTMLElement {
  static readonly observedAttributes = ['src', 'readonly'];

  /** Needed before `src` can be read: the metamodel of the schemas the file uses. */
  metamodel?: OpenOptions['metamodel'];
  /** Read when the view mounts. */
  options: CanvasOptions = {};

  private shown?: Study;
  private view?: Canvas;
  /** Counts the reads `src` starts, so an older one that lands late is dropped. */
  private reads = 0;

  get study(): Study | undefined {
    return this.shown;
  }

  set study(study: Study | undefined) {
    this.shown = study;
    this.mount();
  }

  /** The view on the study, while the element is in a document and has one to show. */
  get canvas(): Canvas | undefined {
    return this.view;
  }

  connectedCallback(): void {
    this.mount();
  }

  disconnectedCallback(): void {
    this.view?.destroy();
    this.view = undefined;
  }

  attributeChangedCallback(name: string): void {
    if (name === 'readonly') this.view?.setEditable(!this.hasAttribute('readonly'));
    if (name === 'src') void this.read();
  }

  /** Read the file `src` names and show it; a `studyflow-error` event says why not. */
  private async read(): Promise<void> {
    const src = this.getAttribute('src');
    if (!src) return;
    const read = ++this.reads;
    try {
      if (!this.metamodel) throw new Error('<studyflow-canvas> reads a file with a metamodel: set element.metamodel first');
      const response = await fetch(src);
      if (!response.ok) throw new Error(`<studyflow-canvas> could not read ${src}: ${response.status}`);
      const study = await Study.open(await response.text(), { metamodel: this.metamodel });
      if (read === this.reads) this.study = study;
    } catch (error) {
      const view = this.ownerDocument.defaultView;
      if (view) this.dispatchEvent(new view.CustomEvent('studyflow-error', { detail: error }));
    }
  }

  private mount(): void {
    this.view?.destroy();
    this.view = undefined;
    if (!this.isConnected || !this.shown) return;
    this.view = new Canvas(this, this.shown, { ...this.options, editable: !this.hasAttribute('readonly') });
  }
}

/** Register `<studyflow-canvas>` (or the element under `name`), once. */
export function defineStudyflowCanvas(name = 'studyflow-canvas'): void {
  if (!customElements.get(name)) customElements.define(name, StudyflowCanvasElement);
}
