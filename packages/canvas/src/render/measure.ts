/**
 * How wide a line of text stands, in the face it is drawn in. A diagram is set in the system's face, whose letters
 * differ from one machine to the next, so a view measures a line in the document it draws in: a browser's has a 2D
 * canvas that knows the face. A document with none (jsdom, a server) answers by the letters' average width, as layout
 * does (`study/text.ts`).
 */

/** The average width of a name's letters, in ems: less than the room `wrap` keeps for them, which would cut a name that stands clear of a glyph. */
export const LETTER_WIDTH = 0.5;

/** The face a line is measured in: what its `<text>` says. */
export interface Face {
  fontSize: number;
  weight: string;
  family: string;
  italic?: boolean;
}

/** The width of `text` set in `face`, in the diagram's units. */
export type Measure = (text: string, face: Face) => number;

/** The measure of a document that draws nothing: every letter the average width. */
export const byLetters: Measure = (text, face) => text.length * face.fontSize * LETTER_WIDTH;

/** A measure by the document's own 2D canvas, where it has one. jsdom names the element and draws nothing: asked for a
 *  context it only logs that it cannot, so the window is asked first whether it draws at all. */
function drawn(doc: Document): Measure | undefined {
  if (typeof doc.defaultView?.CanvasRenderingContext2D !== 'function') return undefined;
  const context = doc.createElement('canvas').getContext('2d');
  if (!context) return undefined;
  return (text, face) => {
    context.font = `${face.italic ? 'italic ' : ''}${face.weight} ${face.fontSize}px ${face.family}`;
    return context.measureText(text).width;
  };
}

/** One measure a document, made the first time it is asked for. */
const MEASURES = new WeakMap<Document, Measure>();

/** How the document `doc` measures a line: by its canvas, else by the letters' average width. */
export function measureIn(doc: Document): Measure {
  const kept = MEASURES.get(doc);
  if (kept) return kept;
  const measure = drawn(doc) ?? byLetters;
  MEASURES.set(doc, measure);
  return measure;
}
