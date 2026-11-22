/**
 * A placeholder, `{name}` or `{name.field}`, the one form every reader takes (docs/reference.qmd, "Placeholders"): a
 * study's texts, the engine and the runners, the views, and the apps' own words (`t('Last saved {when}')`). A view, and
 * an app's words, may end one in `:%`, which draws a number as a percentage (`{max_unanswered:%}`, 0.2 as 20%); a
 * runner leaves that as written.
 */

/**
 * A placeholder as a runner reads it: a letter of any script or `_`, then letters, digits, `_`, `-` and dots, so the
 * braces of YAML or JSON in a value stay put. The Python runners spell it `[^\W\d][\w.-]*`, which matches the same
 * names wherever the two engines' Unicode tables agree.
 */
export const PLACEHOLDER = /\{\s*([\p{L}\p{Nl}\p{No}_][\p{L}\p{N}_.-]*)\s*\}/gu;

/** A placeholder as a view draws it: a {@link PLACEHOLDER}, or one ending in `:%`. */
export const DRAWN_PLACEHOLDER = /\{\s*([\p{L}\p{Nl}\p{No}_][\p{L}\p{N}_.-]*)\s*(:%)?\s*\}/gu;

/** A number as `{name:%}` draws it: 0.2 as `20%`. */
export function asPercentage(value: number): string {
  // 0.07 * 100 is 7.000000000000001 in floating point; twelve digits drop the noise.
  return `${Number((value * 100).toPrecision(12))}%`;
}

/** A value as a view draws it into a text: a number as a percentage after `:%`, anything else as itself; nothing for
 * no value, or for `:%` on what is no number, so the placeholder stays as written. */
export function drawnValue(value: unknown, percent: boolean): string | undefined {
  if (value === undefined) return undefined;
  if (!percent) return String(value);
  return typeof value === 'number' ? asPercentage(value) : undefined;
}

/**
 * `text` with each placeholder `cited` resolves filled in, as a runner is handed it: a text as it is, anything else as
 * its JSON (`true`, `[1,2]`); one that resolves to nothing stays as written. The Python SDK's `fill` writes the same
 * (tests/fixtures/placeholders.json).
 */
export function filled(text: string, cited: (path: string) => unknown): string {
  return text.replace(PLACEHOLDER, (written, path: string) => {
    const value = cited(path);
    return value === undefined || value === null ? written : typeof value === 'string' ? value : JSON.stringify(value);
  });
}
