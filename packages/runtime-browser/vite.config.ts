import { existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { ROOT, aliases, define } from '../../vite.shared'

/** Each plugin's `browser/vite.ts` `devPlugins()`; esbuild resolves the template-literal import at config bundling. */
async function devServerPlugins(): Promise<Plugin[]> {
  const plugins = readdirSync(resolve(ROOT, 'plugins')).filter((name) => existsSync(resolve(ROOT, 'plugins', name, 'browser/vite.ts')))
  const modules = await Promise.all(plugins.map((name) => import(`../../plugins/${name}/browser/vite.ts`)))
  return modules.flatMap((module: { devPlugins(): Plugin[] }) => module.devPlugins())
}

// https://vite.dev/config/
export default defineConfig(async ({ command }) => ({
  // Built asset URLs stay relative, as the build lands under <site>/run/; in dev the modeler's server hosts this at /run/.
  base: command === 'serve' ? '/run/' : '',
  define,
  plugins: [
    tailwindcss(),
    react(),
    ...(command === 'serve' ? await devServerPlugins() : []),
  ],
  resolve: { alias: aliases },
  server: {
    fs: { allow: [ROOT] },
  },
  build: {
    outDir: '../../dist/run',
    emptyOutDir: true,  // its own corner of dist/: the two builds run in either order
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: {
        runner: resolve(import.meta.dirname, 'index.html'),
        // What the modeler asks before Run, in a hidden frame (src/check.ts).
        check: resolve(import.meta.dirname, 'check.html'),
      },
    },
  },
}))
