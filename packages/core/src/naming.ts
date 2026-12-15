/** A name without a colon has no prefix and is its own local name. */
export function splitQName(name: string): { prefix: string | undefined; localName: string } {
  const at = name.indexOf(':');
  return at < 0 ? { prefix: undefined, localName: name } : { prefix: name.slice(0, at), localName: name.slice(at + 1) };
}

export function toPrefix(name: string): string {
  return splitQName(name).prefix ?? '';
}

export function toLocalName(name: string): string {
  return splitQName(name).localName;
}

export function firstSentence(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return (flat.match(/^.*?[.!?](?=\s+[A-Z(“"]|\s*$)/)?.[0] ?? flat).trim();
}
