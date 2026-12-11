import { Fragment, useState, useSyncExternalStore } from 'react';
import { Modal } from '@modeler/app/ui/Modal';
import { firstSentence } from '@core/naming';
import { PLUGINS, SCHEMAS, SCHEMA_LOAD_FAILURES, schemasOfPlugin } from '@core/notation/loader';
import { installedSchemas } from '@modeler/app/installedSchemas';
import { useModeler } from '@modeler/app/useModeler';
import { loadEnabledSchemas } from '@modeler/app/plugins';
import { useMetamodel } from '@modeler/app/editor/hooks';
import { contributions, featureStates, resolveFeatures } from '@modeler/app/features';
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
      {link(URLS.githubRepo, ICONS.sourceCode, t('Source code'))}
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
      <SectionHeader title={t('Plugins')} description={t('What the app loads: each plugin\'s elements, and the app\'s own views, panels and commands.')} />
      {waiting && <ReloadBanner />}
      <table className={s.table}>
        <thead>
          <tr className={s.tableHead}>
            <th scope="col" className={s.headCell}>{t('ID')}</th>
            <th scope="col" className={s.headCell}>{t('Needs')}</th>
            <th scope="col" className={s.headCell}>{t('Description')}</th>
            <th scope="col" className={s.headCell} />
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            const said = line.control === 'unread' ? t("Couldn't be read: {message}", { message: line.problem ?? '' }) : line.problem ?? line.description;
            return (
              <tr key={`${line.from} ${line.id}`} className={s.tableRow}>
                <td className={`${s.cell} ${s.id}`}>{line.id}</td>
                <td className={`${s.cell} ${s.needs}`}>
                  {line.needs.map((need, index) => (
                    <Fragment key={need.id}>
                      {index > 0 && ', '}
                      {need.off ? <span className={s.needOff} title={t('Off')}>{need.id}</span> : need.id}
                    </Fragment>
                  ))}
                </td>
                <td className={`${s.cell} ${s.description} ${line.problem ? s.problem : s.said}`}>{said}</td>
                <td className={`${s.cell} ${s.switchCell}`}>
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
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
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
        description={t('Clears what this browser keeps for the app: its settings, the study it saved, its recent files and what its plugins stored. The open study stays on the canvas.')}
      />
      <button type="button" className={s.inlineBtnDanger} onClick={reset}>{t('Reset the App')}</button>
    </section>
  );
}

/** The Advanced page: a section each, more to come. */
function AdvancedSection() {
  return (
    <div className={s.sections}>
      <PluginsSection />
      <ResetSection />
    </div>
  );
}

// A feature's pages (a plugin's account it signs in to) follow the app's own; Advanced stands at the sidebar's foot,
// over what the app is.
const OWN: SettingsSection[] = [
  { id: 'editor', label: t('Editor'), Component: EditorSection },
];
const FOOT: SettingsSection[] = [
  { id: 'advanced', label: t('Advanced'), Component: AdvancedSection },
];

export function SettingsView({ onClose }: { onClose: () => void }) {
  const TOP = [...OWN, ...contributions('settings')];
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
