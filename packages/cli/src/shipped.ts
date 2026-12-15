import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The first that holds `marker` of: `checkout` when this bundle is in one, Homebrew's `libexec/<installed>`, and
 * `<installed>` beside the binary, as the release tarball unpacks. */
export function shipped(checkout: string, installed: string, marker: string): string | undefined {
  const candidates: string[] = [];
  if (import.meta.url.startsWith('file:')) candidates.push(fileURLToPath(new URL(`../../../${checkout}`, import.meta.url)));
  try {
    const binDir = path.dirname(realpathSync(process.execPath));
    candidates.push(path.join(binDir, '..', 'libexec', installed), path.join(binDir, installed));
  } catch { /* execPath is unreadable on some sandboxes; the other candidates still stand */ }
  return candidates.find((candidate) => existsSync(path.join(candidate, marker)));
}
