export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** A digest as a study registers one. */
export const DIGEST = /^sha256:[0-9a-f]{64}$/;

export async function digestOf(data: string | Uint8Array): Promise<string> {
  return `sha256:${await sha256Hex(data)}`;
}
