/** What keeps a YAML text from being a mapping, for somebody who does not know YAML. */
import * as yaml from 'js-yaml';

import { isMapping } from '@core/model/types';

/** `line` counts from 1. */
export type MappingError = { line: number; reason: string };

/** What `PLAIN` says to more than one reason. */
const PAIR = 'expected "name: value", with a space after the colon';
const UNFIT = 'check the quotes, line breaks and indentation, or put the whole value in quotes';
const SIGN = 'a value that begins with ">", "|", "*" or "!" needs quotes';
const INSIDE = 'check the commas, colons, quotes and brackets';
const NO_QUOTE = 'the closing quote is missing';
const BACKSLASH = 'in double quotes, write \\\\ for a backslash';

/** js-yaml's reasons inside brackets: the text ends there, or goes on with neither a comma nor the closing bracket. */
const UNCLOSED = 'unexpected end of the stream within a flow collection';
const NO_COMMA = 'missed comma between flow collection entries';

/** js-yaml's reasons for somebody who does not know YAML, in words that are true wherever it gives the reason. */
const PLAIN: Record<string, string> = {
  'can not read a block mapping entry; a multiline key may not be an implicit key': PAIR,
  'can not read an implicit mapping pair; a colon is missed': PAIR,
  'a whitespace character is expected after the key-value separator within a block mapping': PAIR,
  'end of the stream or a document separator is expected': 'expected "name: value", indented like the others',
  'bad indentation of a mapping entry': UNFIT,
  'bad indentation of a sequence entry': UNFIT,
  'tab characters must not be used in indentation': 'use spaces at the start of the line, not a tab',
  'unexpected end of the stream within a double quoted scalar': NO_QUOTE,
  'unexpected end of the stream within a single quoted scalar': NO_QUOTE,
  [UNCLOSED]: 'the closing bracket is missing',
  [NO_COMMA]: INSIDE,
  "expected the node content, but found ','": INSIDE,
  'a line break is expected': SIGN,
  'unidentified alias': SIGN,
  'name of an alias node must contain at least one character': SIGN,
  'tag suffix cannot contain flow indicator characters': SIGN,
  'unknown escape sequence': BACKSLASH,
  'expected hexadecimal character': BACKSLASH,
  'duplicated mapping key': 'the same name is used twice',
  'expected a single document in the stream, but found more': 'a line of "---" or "..." ends the text; remove it',
};

/** Why js-yaml reads no mapping from `lines`, blamed on the last one. Empty ones name no values, which is fine. */
function refusal(lines: string[]): MappingError | undefined {
  const text = lines.join('\n');
  try {
    const read = yaml.load(text);
    // YAML reads a bare date as a `Date`.
    if (read === undefined || read === null || (isMapping(read) && !(read instanceof Date))) return undefined;
    return { line: lines.length, reason: Array.isArray(read) ? 'expected "name: value", but found a list' : PAIR };
  } catch (error) {
    const { mark, reason } = error as yaml.YAMLException;
    // A comma or a bracket is missing after the last thing js-yaml read, which may be lines above.
    return { line: reason === NO_COMMA ? text.slice(0, mark.position).trimEnd().split('\n').length : lines.length, reason };
  }
}

/** A line with an entry of its own, so not the rest of a quoted text: `- f`, `name: value`, or `"f",` in brackets. */
const ENTRY = /^\s*(- |\S+:|["'][^"']*["'],?\s*$)/;

/** Why `text` is no YAML mapping, and the line to change. */
export function mappingError(text: string): MappingError | undefined {
  const lines = text.split('\n');
  let mistake: MappingError | undefined;
  // js-yaml gives up after the mistake, so lines come off the end until the rest reads: the last one off has it.
  for (let end = lines.length; end > 0; end--) {
    const refused = refusal(lines.slice(0, end));
    if (!refused) break;
    // The rest may only wait for a bracket or a quote that a line taken off closes.
    const waits = refused.reason === UNCLOSED || (PLAIN[refused.reason] === NO_QUOTE && !ENTRY.test(lines[end]));
    if (waits && mistake && mistake.reason !== refused.reason) break;
    mistake = refused;
  }
  // js-yaml quotes the text in `unidentified alias "Press*"`, which `PLAIN` has without it.
  return mistake && { ...mistake, reason: PLAIN[mistake.reason.split(' "')[0]] ?? mistake.reason };
}
