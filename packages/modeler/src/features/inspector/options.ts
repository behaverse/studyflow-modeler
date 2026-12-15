import type { EnumLiteral } from '@core/notation';

/** `name` is shown and `value` kept in the file; `aside` follows the label, and typing does not match it. */
export type Option = { name: string; value: string; description?: string; aside?: string };

export function toOptions(literals: EnumLiteral[] | undefined): Option[] {
  return (literals ?? []).map((literal) => ({
    name: literal.name,
    value: String(literal.value),
    description: literal.description,
  }));
}

export function filterOptions(options: Option[], query: string): Option[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter((option) =>
    option.name.toLowerCase().includes(q)
    || option.value.toLowerCase().includes(q)
    || option.description?.toLowerCase().includes(q));
}

/** Toggles `literal`, keeping the schema's order, then the values the schema does not name. */
export function toggleLiteral(options: Option[], values: string[], literal: string): string[] {
  const named = options.map((option) => option.value);
  const selected = new Set(values);
  if (!selected.delete(literal)) selected.add(literal);
  return [...named.filter((value) => selected.has(value)), ...values.filter((value) => !named.includes(value))];
}

/** The field shows a literal's label, so typing a label stores its value ("N-Back (NB)" -> "NB"); other text is kept. */
export function resolveTyped(options: Option[], text: string): string {
  const typed = text.trim().toLowerCase();
  if (!typed) return '';
  const match = options.find((option) => option.name.toLowerCase() === typed || option.value.toLowerCase() === typed);
  return match ? match.value : text.trim();
}
