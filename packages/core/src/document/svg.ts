const DEFINITIONS = /<(\w+:)?definitions[\s>][\s\S]*<\/\1definitions>/;

/** The `<definitions>` an export nests in `<metadata>`, read without a DOM so the CLI reads what the modeler opens. */
export function extractStudyflowFromSvg(svg: string): string {
  const match = svg.match(DEFINITIONS);
  if (!match) throw new Error('The SVG carries no studyflow.');
  return match[0];
}

export function replaceStudyflowInSvg(svg: string, xml: string): string {
  extractStudyflowFromSvg(svg);
  // The XML prolog belongs to a document, not to an element nested in the SVG's `<metadata>`.
  return svg.replace(DEFINITIONS, () => xml.replace(/^<\?xml[^>]*\?>\s*/, ''));
}
