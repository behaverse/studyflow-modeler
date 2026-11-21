/**
 * A qualified name is `prefix:localName`: `bpmn:Task` is `bpmn` and `Task`. A name without a colon has no prefix and is
 * its own local name. This module alone takes a name apart.
 */
export function splitQName(name: string): { prefix: string | undefined; localName: string } {
  const at = name.indexOf(':');
  return at < 0 ? { prefix: undefined, localName: name } : { prefix: name.slice(0, at), localName: name.slice(at + 1) };
}

/** The prefix of `name`, and `''` where it has none: `bpmn` of `bpmn:Task`. */
export function toPrefix(name: string): string {
  return splitQName(name).prefix ?? '';
}

/** The local name of `name`: `Task` of `bpmn:Task`, and of `Task`. */
export function toLocalName(name: string): string {
  return splitQName(name).localName;
}

export function firstSentence(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return (flat.match(/^.*?[.!?](?=\s+[A-Z(“"]|\s*$)/)?.[0] ?? flat).trim();
}
