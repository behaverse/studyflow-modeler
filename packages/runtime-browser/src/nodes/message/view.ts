export type MessageView = { texts: string[]; fields: [label: string, value: string][]; options: string[] };

const OPTIONS = ['ResponseOptions', 'options'];

/** The content is the sending step's data inputs by source id, or one value; a list of strings under `ResponseOptions`
 * (or `options`) is what the person answers with. */
export function viewOf(content: unknown): MessageView {
  const view: MessageView = { texts: [], fields: [], options: [] };
  const show = (value: unknown): void => {
    if (value === null || value === undefined) return;
    if (typeof value !== 'object') {
      view.texts.push(String(value));
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(show);
      return;
    }
    for (const [key, held] of Object.entries(value)) {
      if (OPTIONS.includes(key) && Array.isArray(held) && held.every((option) => typeof option === 'string')) {
        view.options.push(...held.filter((option) => !view.options.includes(option)));
      } else if (held !== null && held !== undefined) {
        view.fields.push([key, typeof held === 'object' ? JSON.stringify(held) : String(held)]);
      }
    }
  };
  const sources = content && typeof content === 'object' && !Array.isArray(content) && !OPTIONS.some((key) => key in content)
    ? Object.values(content)
    : [content];
  sources.forEach(show);
  return view;
}
