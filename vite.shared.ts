import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/* What the Vite apps (the modeler, the browser runner, the CLI) share: the repo's one
 * version and the source aliases. One build serves the webapp and the desktop app alike: the
 * desktop app tells itself apart at runtime (assets/css/desktop.css). */

export const ROOT = import.meta.dirname

/** The repo's one version, from the root package.json; every app and the CLI binary carry it as APP_VERSION. */
export const VERSION: string = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf-8')).version
export const define = { 'import.meta.env.APP_VERSION': JSON.stringify(VERSION) }

/** Workspace packages are consumed as TypeScript source, at the paths tsconfig.json gives them (`paths`, each
 * `<name>/*` to one folder): read from it, so a path is written once. The file is plain JSON for that. */
const { paths } = JSON.parse(readFileSync(resolve(ROOT, 'tsconfig.json'), 'utf-8')).compilerOptions as { paths: Record<string, [string]> }
export const aliases = Object.entries(paths).map(([name, [folder]]) => (
  { find: name.replace(/\/\*$/, ''), replacement: resolve(ROOT, folder.replace(/\/\*$/, '')) }
))
