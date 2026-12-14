/**
 * The plugins' features: each plugin whose `SKILL.md` names a modeler module (`metadata.modeler`) gives what it adds in
 * its `modeler.ts` (`PluginModule`), and becomes a feature named after the plugin, which the entry hands boot after the
 * app's own (`index.tsx`).
 */

import { PLUGINS } from '@core/notation/loader';
import type { PluginManifest } from '@core/notation/plugin';
import type { FeatureModule, PluginModule } from '@modeler/app/feature';

// Loads every plugin's `modeler.ts` eagerly, so the entry can hand boot the plugins' features. The module is always
// that file; `metadata.modeler` in `SKILL.md` says that the plugin has one.
const modules = import.meta.glob('@plugins/*/modeler.ts', { eager: true, import: 'default' }) as Record<string, PluginModule>;

function loadPluginModules(): { plugin: PluginManifest; module: PluginModule }[] {
  const loaded: { plugin: PluginManifest; module: PluginModule }[] = [];
  for (const plugin of PLUGINS) {
    if (!plugin.modelerModule) continue;
    const key = Object.keys(modules).find((path) => path.endsWith(`/${plugin.name}/${plugin.modelerModule}`));
    if (!key) {
      console.error(`[studyflow plugin] ${plugin.name}/SKILL.md names modeler ${plugin.modelerModule}, but there is no such module`);
      continue;
    }
    loaded.push({ plugin, module: modules[key] });
  }
  return loaded;
}

const BY_PLUGIN = loadPluginModules();

/** Each plugin's feature: its name, and its own description or else its manifest's, over what its `modeler.ts` adds. */
export const PLUGIN_FEATURES: readonly FeatureModule[] = BY_PLUGIN.map(({ plugin, module }) => ({
  feature: { ...module, id: plugin.name, description: module.description ?? plugin.description },
  plugin,
}));
