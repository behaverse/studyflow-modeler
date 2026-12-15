import { useState, useSyncExternalStore } from 'react';
import { Modal } from '@modeler/app/ui/Modal';
import { firstSentence } from '@core/naming';
import { PLUGINS, SCHEMAS, SCHEMA_LOAD_FAILURES, schemasOfPlugin } from '@core/notation/loader';
import { installedSchemas, isServedByCli } from '@modeler/app/installedSchemas';
import { useModeler } from '@modeler/app/useModeler';
import { loadEnabledSchemas, shippedSchemas } from '@modeler/app/plugins';
import { DEFAULT_SCHEMAS_URL, sourceOrder, type SchemaSourceId } from '@modeler/app/schemaSources';
import { useMetamodel } from '@modeler/app/editor/hooks';
import { featureStates, resolveFeatures } from '@modeler/app/features';
import { offered } from '@modeler/app/offered';
import { notify } from '@modeler/app/noticeStore';
import { APP_VERSION } from '@modeler/app/version';
import { APP_NAME, URLS } from '@modeler/app/constants';
import { ICONS } from '@modeler/app/icons';
import { supportsFileSystemAccess } from '@modeler/app/diagram/fileHandle';
import { getSettings, resetApp, setSettings, subscribeSettings, type Settings } from '@modeler/app/settings/store';
import { Row, SectionHeader, SelectControl, ToggleControl } from '@modeler/app/settings/controls';
import { pluginLines, type PluginLine, type ShippedPlugin } from '@modeler/app/settings/pluginList';
import type { SettingsSection } from '@modeler/app/settings/sections';
import { settingsView as s } from '@modeler/app/settings/styles';
import { t } from '@modeler/app/i18n';

function useSettings(): { settings: Settings; update: (partial: Partial<Settings>) => void } {
  const settings = useSyncExternalStore(subscribeSettings, getSettings, getSettings);
  return { settings, update: setSettings };
}

/** What the app is, at the sidebar's foot: its version, and its source code and documentation a glyph each. */
function About() {
  const link = (href: string, icon: string, says: string) => (
    <a href={href} target="_blank" rel="noreferrer" className={s.aboutLink} title={says} aria-label={says}>
      <i className={icon} aria-hidden="true" />
    </a>
  );
  return (
    <div className={s.about}>
      <span className={s.version} title={t('{app} {version}', { app: APP_NAME, version: APP_VERSION })}>
        {t('v{version}', { version: APP_VERSION })}
      </span>
      {link(URLS.githubRepo, ICONS.sourceCode, t('Source Code'))}
      {link(URLS.docs, ICONS.documentation, t('Documentation'))}
    </div>
  );
}

function EditorSection() {
  const { settings, update } = useSettings();

  return (
    <>
      <SectionHeader title={t('Editor')} />

      <Row
        label={t('Snap to grid')}
        control={
          <ToggleControl
            label={t('Snap to grid')}
            checked={settings.snapToGrid}
            onChange={(snapToGrid) => update({ snapToGrid })}
          />
        }
      />


      <Row
        label={t('Auto-save')}
        control={
          <SelectControl
            label={t('Auto-save')}
            value={settings.diagramAutoSave}
            onChange={(diagramAutoSave) => update({ diagramAutoSave })}
            options={[
              { value: 'off', label: t('Off') },
              { value: 'local', label: t('On (this browser)') },
            ]}
          />
        }
      />

      <Row
        label={t('Write to the opened file')}
        help={supportsFileSystemAccess() ? undefined : t('Needs Chrome or Edge.')}
        control={
          <ToggleControl
            label={t('Write to the opened file')}
            checked={settings.autoSaveToFile && supportsFileSystemAccess()}
            onChange={(autoSaveToFile) => update({ autoSaveToFile })}
            disabled={!supportsFileSystemAccess()}
          />
        }
      />
    </>
  );
}

/** A change that waits for the next load, and the way to load now. */
function ReloadBanner() {
  return (
    <div className={`${s.pending} sticky top-0 z-10`}>
      <p className={`${s.rowHelp} flex items-center gap-1.5`}>
        {t('Applies after a reload.')}<button
          type="button"
          className={`ms-2 shrink-0 ${s.inlineBtn}`}
          onClick={() => window.location.reload()}
        >
          {t('Reload Now')}</button>
      </p>
    </div>
  );
}

/** Where a shipped plugin stands on the Plugins list: by the first schema it brings, in the schemas' order; one that
 * brings none, after them. */
const placeOf = ({ schemas }: ShippedPlugin) => (schemas.length > 0 ? SCHEMAS.indexOf(schemas[0]) : SCHEMAS.length);

/** The shipped plugins as the Plugins list reads them. */
const SHIPPED: ShippedPlugin[] = PLUGINS
  .map(({ name, description }) => {
    const prefixes = schemasOfPlugin(name).map((model) => model.prefix);
    return { name, description, schemas: SCHEMAS.filter((schema) => prefixes.includes(schema.prefix)) };
  })
  .sort((a, b) => placeOf(a) - placeOf(b));

function loadFailed(err: unknown) {
  notify('error', t('Could not load it: {reason}', { reason: err instanceof Error ? err.message : String(err) }));
}

/**
 * Every plugin on one list (`pluginList.ts`): those that ship with the app, those installed beside the CLI, and the
 * app's own features. A line is the plugin's id, the ids of the features it needs, what it gives, and its switch. A
 * vocabulary switched on loads now; everything else waits for the next load, which the line over the list offers.
 */
function PluginsSection() {
  const { settings, update } = useSettings();
  const modeler = useModeler();
  // What is loaded is what the open study is read with.
  const { catalog } = useMetamodel(modeler);
  const [loading, setLoading] = useState(false);

  const states = featureStates();
  // What the next load will run with.
  const next = resolveFeatures(states.map(({ module }) => module), settings.disabledFeatures);
  const lines = pluginLines({
    shipped: SHIPPED,
    failures: SCHEMA_LOAD_FAILURES,
    installed: installedSchemas().map(({ plugin, description, model }) => ({ plugin, description, prefix: model.prefix, blurb: firstSentence(model.description ?? '') })),
    features: next,
    disabledSchemas: settings.disabledSchemas,
    diagnostics: catalog.diagnostics,
    sources: shippedSchemas().from,
    order: shippedSchemas().order,
  });

  // A vocabulary turned off stays loaded until a reload, since reading the study without it would drop its elements;
  // boot alone reads the features, so one switched either way waits for it too.
  const offNext = new Set(next.filter(({ off }) => off).map(({ module }) => module.feature.id));
  const waiting = catalog.schemas.some((schema) => settings.disabledSchemas.includes(schema.prefix))
    || states.some(({ module, off }) => !!off !== offNext.has(module.feature.id));

  function toggle(line: PluginLine, on: boolean) {
    if (line.from === 'app') {
      const off = new Set(settings.disabledFeatures);
      if (on) off.delete(line.id);
      else off.add(line.id);
      // Stored only for the features this build has, so one a later build drops is let go.
      update({ disabledFeatures: lines.filter((other) => other.from === 'app' && off.has(other.id)).map((other) => other.id) });
      return;
    }
    const off = new Set(settings.disabledSchemas);
    for (const prefix of line.schemas) {
      if (on) off.delete(prefix);
      else off.add(prefix);
    }
    // A required schema is never stored as off.
    update({ disabledSchemas: SCHEMAS.filter((schema) => !schema.required && off.has(schema.prefix)).map((schema) => schema.prefix) });
    if (!on) return;
    setLoading(true);
    loadEnabledSchemas(modeler).catch(loadFailed).finally(() => setLoading(false));
  }

  return (
    <section className={s.section}>
      <SectionHeader title={t('Plugins')} />
      {waiting && <ReloadBanner />}
      <ul className={s.plugins}>
        {lines.map((line) => {
          const said = line.control === 'unread' ? t("Couldn't be read: {message}", { message: line.problem ?? '' }) : line.problem ?? line.description.replace(/\.$/, '');
          return (
            <li key={`${line.from} ${line.id}`} className={s.plugin} data-testid={`plugin-${line.id}`}>
              <code className={s.pluginId}>{line.id}</code>
              <div className={s.pluginText}>
                <p className={line.problem ? s.problem : s.said}>{said}</p>
                {line.needs.length > 0 && (
                  <p className={s.needs}>
                    {t('Needs')}{' '}
                    {line.needs.map((need, index) => (
                      <span key={need.id}>
                        {index > 0 && ', '}
                        <span className={need.off ? s.needOff : undefined} title={need.off ? t('Off') : undefined}>{need.id}</span>
                      </span>
                    ))}
                  </p>
                )}
              </div>
              <span className={s.pluginSource}>{line.sources.map((source) => SOURCE_NAMES[source]).join(', ')}</span>
              <div className={s.pluginSwitch}>
                {line.control === 'required' && <span className={s.fixed}>{t('Required')}</span>}
                {line.control === 'installed' && <span className={s.fixed}>{t('Installed')}</span>}
                {(line.control === 'free' || line.control === 'held') && (
                  <ToggleControl
                    label={line.id}
                    checked={line.on}
                    onChange={(on) => toggle(line, on)}
                    disabled={line.control === 'held' || (loading && line.from !== 'app')}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A source's name, as the plugin registry shows it. */
const SOURCE_NAMES: Record<SchemaSourceId, string> = {
  local: t('Local'),
  remote: t('Remote'),
  packaged: t('Packaged'),
};

/** `order` with `id` moved to `index` among the sources `shown`; one not shown keeps its place. */
function moved(order: readonly SchemaSourceId[], shown: readonly SchemaSourceId[], id: SchemaSourceId, index: number): SchemaSourceId[] {
  const rest = shown.filter((other) => other !== id);
  const next = [...rest.slice(0, index), id, ...rest.slice(index)];
  return order.map((slot) => (shown.includes(slot) ? next.shift()! : slot));
}

/**
 * The plugin registry: where the shipped plugins' schemas are read from. Every source is read, and one higher up
 * overrides the same schema lower down. A row is dragged into place, or moved by its handle's arrow keys; a change
 * waits for the next load.
 */
function RegistrySection() {
  const { settings, update } = useSettings();
  const booted = shippedSchemas();
  const order = sourceOrder(settings.schemaSources);
  // The local folder is one only `studyflow ui` serves.
  const shown = order.filter((id) => id !== 'local' || isServedByCli());
  const [dragged, setDragged] = useState<SchemaSourceId>();
  const [over, setOver] = useState<SchemaSourceId>();
  const waiting = order.join() !== booted.order.join() || settings.schemasUrl.trim() !== booted.url.trim();

  const move = (id: SchemaSourceId, index: number) => update({ schemaSources: moved(order, shown, id, Math.max(0, Math.min(shown.length - 1, index))) });
  const end = () => {
    setDragged(undefined);
    setOver(undefined);
  };
  /** The dragged row takes the place of the one it is dropped on. */
  const drop = (target: SchemaSourceId) => {
    if (dragged && dragged !== target) move(dragged, shown.indexOf(target));
    end();
  };

  // A source shows nothing unless it could not be read at all.
  const stateOf = (id: SchemaSourceId) => {
    const state = booted.states[id];
    return state.state === 'failed'
      ? <span className={`${s.sourceState} ${s.sourceFailed}`} title={state.reason}>{t('Unreachable')}</span>
      : null;
  };

  return (
    <section className={s.section}>
      <SectionHeader title={t('Plugin registry')} description={t('Where plugins load from. Higher overrides lower; drag to reorder.')} />
      {waiting && <ReloadBanner />}
      <ol className={s.sources} aria-label={t('Schema sources')}>
        {shown.map((id, index) => (
          <li
            key={id}
            draggable
            onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; setDragged(id); }}
            onDragOver={(event) => { event.preventDefault(); setOver(id); }}
            onDragEnd={end}
            onDrop={(event) => { event.preventDefault(); drop(id); }}
            className={`${s.source} ${dragged === id ? s.sourceDragged : ''} ${dragged && over === id && dragged !== id ? (shown.indexOf(dragged) > index ? s.dropAbove : s.dropBelow) : ''}`}
            data-testid={`schema-source-${id}`}
          >
            <button
              type="button"
              className={s.grip}
              title={t('Drag to reorder')}
              aria-label={t('Move {source}', { source: SOURCE_NAMES[id] })}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                event.preventDefault();
                move(id, index + (event.key === 'ArrowUp' ? -1 : 1));
              }}
            >
              <i className={s.gripGlyph} aria-hidden="true" />
            </button>
            <span className={s.sourceRank} aria-hidden="true">{index + 1}</span>
            <span className={s.sourceName}>{SOURCE_NAMES[id]}</span>
            {id === 'remote' && (
              <input
                type="url"
                className={s.sourceUrl}
                aria-label={t('Schemas folder')}
                title={t('A folder of schemas: studyflow/, or one of its versions/ for an earlier set.')}
                value={settings.schemasUrl}
                placeholder={DEFAULT_SCHEMAS_URL}
                spellCheck={false}
                // Its end is what tells one folder from another (`studyflow/`, `versions/v26.1210/`), so it shows
                // there while the field is not being edited.
                ref={(field) => { if (field && document.activeElement !== field) field.scrollLeft = field.scrollWidth; }}
                onBlur={(event) => { event.currentTarget.scrollLeft = event.currentTarget.scrollWidth; }}
                draggable
                onDragStart={(event) => { event.preventDefault(); event.stopPropagation(); }}
                onChange={(event) => update({ schemasUrl: event.target.value })}
              />
            )}
            {stateOf(id)}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The one way back to the app as it first opened in this browser. The open study stays on the canvas. */
function ResetSection() {
  const modeler = useModeler();

  function reset() {
    if (!window.confirm(t('Reset the app? Its settings, the study this browser saved, its recent files and what its plugins stored are cleared. This cannot be undone.'))) return;
    resetApp();
    // The open study stays on the canvas, in no file: its link is among what was cleared.
    modeler.link.unlink();
    // A vocabulary that was switched off is on again, and loads as one switched on does.
    loadEnabledSchemas(modeler).catch(loadFailed);
    notify('info', t('The app is reset.'));
  }

  return (
    <section className={s.split}>
      <SectionHeader
        title={t('Reset')}
        description={t('Clear the app\'s settings and saved data in this browser.')}
      />
      <button type="button" className={s.inlineBtnDanger} onClick={reset}>{t('Reset the App')}</button>
    </section>
  );
}

/** The Advanced page: a section each, more to come. */
function AdvancedSection() {
  return (
    <div className={s.sections}>
      <RegistrySection />
      <PluginsSection />
      <ResetSection />
    </div>
  );
}

// A feature's pages (a plugin's account it signs in to) follow the app's own, a plugin's while its vocabulary is loaded
// (`offered`); Advanced stands at the sidebar's foot, over what the app is.
const OWN: SettingsSection[] = [
  { id: 'editor', label: t('Editor'), Component: EditorSection },
];
const FOOT: SettingsSection[] = [
  { id: 'advanced', label: t('Advanced'), Component: AdvancedSection },
];

export function SettingsView({ onClose }: { onClose: () => void }) {
  const { catalog } = useMetamodel(useModeler());
  const TOP = [...OWN, ...offered('settings', catalog)];
  const [active, setActive] = useState(TOP[0].id);
  const ActiveSection = [...TOP, ...FOOT].find((sec) => sec.id === active)!.Component;

  const item = (sec: SettingsSection) => (
    <li key={sec.id}>
      <button
        type="button"
        onClick={() => setActive(sec.id)}
        aria-current={active === sec.id ? 'page' : undefined}
        className={`${s.sidebarItem} ${active === sec.id ? s.sidebarItemActive : ''}`}
      >
        {sec.label}
      </button>
    </li>
  );

  return (
    <Modal isOpen onClose={onClose} title={t('Settings')} size="xl" testId="settings-view">
      <div className={s.body}>
        <nav className={s.sidebar} aria-label={t('Settings sections')}>
          <ul className={s.sidebarList}>{TOP.map(item)}</ul>
          <div className={s.sidebarFoot}>
            <ul className={s.sidebarList}>{FOOT.map(item)}</ul>
            <About />
          </div>
        </nav>

        <main className={s.content}>
          <div className={s.contentInner}>
            <ActiveSection />
          </div>
        </main>
      </div>
    </Modal>
  );
}
