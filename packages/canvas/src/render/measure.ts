/** In ems; below the room `wrap` keeps per letter, which would cut a name that stands clear of a glyph. */
export const LETTER_WIDTH = 0.5;

/** What a line's `<text>` says. */
export interface Face {
  fontSize: number;
  weight: string;
  family: string;
  italic?: boolean;
}

/** The width of `text` set in `face`, in the diagram's units. */
export type Measure = (text: string, face: Face) => number;

/** For a document that draws nothing, as layout measures (`study/text.ts`). */
export const byLetters: Measure = (text, face) => text.length * face.fontSize * LETTER_WIDTH;

/** jsdom has the element but no context, and logs when asked for one, so the window is asked first whether it draws. */
function drawn(doc: Document): Measure | undefined {
  if (typeof doc.defaultView?.CanvasRenderingContext2D !== 'function') return undefined;
  const context = doc.createElement('canvas').getContext('2d');
  if (!context) return undefined;
  return (text, face) => {
    context.font = `${face.italic ? 'italic ' : ''}${face.weight} ${face.fontSize}px ${face.family}`;
    return context.measureText(text).width;
  };
}

const MEASURES = new WeakMap<Document, Measure>();

/** The system face differs by machine, so a line is measured where it is drawn: by the document's 2D canvas, else by letters. */
export function measureIn(doc: Document): Measure {
  const kept = MEASURES.get(doc);
  if (kept) return kept;
  const measure = drawn(doc) ?? byLetters;
  MEASURES.set(doc, measure);
  return measure;
}
