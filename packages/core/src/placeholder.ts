/**
 * One form for every reader (docs/reference.qmd). A view or an app's words may end one in `:%`, drawing 0.2 as 20%; a
 * runner leaves that as written.
 */

/**
 * A name starts with a letter or `_`, so YAML or JSON braces stay put. Python spells it `[^\W\d][\w.-]*`, the same names
 * wherever both Unicode tables agree.
 */
export const PLACEHOLDER = /\{\s*([\p{L}\p{Nl}\p{No}_][\p{L}\p{N}_.-]*)\s*\}/gu;

/** A {@link PLACEHOLDER} as a view reads it, `:%` allowed. */
export const DRAWN_PLACEHOLDER = /\{\s*([\p{L}\p{Nl}\p{No}_][\p{L}\p{N}_.-]*)\s*(:%)?\s*\}/gu;

/** A number as `{name:%}` draws it: 0.2 as `20%`. */
export function asPercentage(value: number): string {
  // 0.07 * 100 is 7.000000000000001 in floating point; twelve digits drop the noise.
  return `${Number((value * 100).toPrecision(12))}%`;
}

/** `undefined` leaves the placeholder as written. */
export function drawnValue(value: unknown, percent: boolean): string | undefined {
  if (value === undefined) return undefined;
  if (!percent) return String(value);
  return typeof value === 'number' ? asPercentage(value) : undefined;
}

/** A non-text value goes in as its JSON; the Python SDK's `fill` matches (tests/fixtures/placeholders.json). */
export function filled(text: string, cited: (path: string) => unknown): string {
  return text.replace(PLACEHOLDER, (written, path: string) => {
    const value = cited(path);
    return value === undefined || value === null ? written : typeof value === 'string' ? value : JSON.stringify(value);
  });
}
