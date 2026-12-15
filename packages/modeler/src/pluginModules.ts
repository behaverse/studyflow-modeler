
import { PLUGINS } from '@core/notation/loader';
import type { PluginManifest } from '@core/notation/plugin';
import type { FeatureModule, PluginModule } from '@modeler/app/feature';

// The glob finds only `modeler.ts`; `metadata.modeler` in `SKILL.md` says a plugin has one.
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

export const PLUGIN_FEATURES: readonly FeatureModule[] = BY_PLUGIN.map(({ plugin, module }) => ({
  feature: { ...module, id: plugin.name, description: module.description ?? plugin.description },
  plugin,
}));
