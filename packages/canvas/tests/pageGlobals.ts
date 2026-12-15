/** Lends jsdom's `HTMLElement` and `customElements` to Node, so a spec can import `src/element.ts`; import this before it. */

import { installDocument } from './canvasHarness';

const page = installDocument().defaultView!;
Object.assign(globalThis, { HTMLElement: page.HTMLElement, customElements: page.customElements });
