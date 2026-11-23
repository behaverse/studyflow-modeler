import { Fragment, useMemo, useState, useSyncExternalStore } from 'react';
import { Modal } from '@modeler/app/ui/Modal';
import { SCHEMAS, SCHEMA_LOAD_FAILURES } from '@core/notation/loader';
import { installedSchemas } from '@modeler/app/installedSchemas';
import { useModeler } from '@modeler/app/useModeler';
import { loadEnabledSchemas } from '@modeler/app/skills';
import { useMetamodel } from '@modeler/app/editor/hooks';
import { contributions, featureStates, resolveFeatures } from '@modeler/app/features';
import { notify } from '@modeler/app/noticeStore';
import { ICONS } from '@modeler/app/icons';
import { APP_VERSION } from '@modeler/app/version';
import { URLS } from '@modeler/app/constants';
import { supportsFileSystemAccess } from '@modeler/app/diagram/fileHandle';
import {
  clearAllLocalData,
  getSettings,
  getStorageEstimate,
  resetSettings,
  setSettings,
  subscribeSettings,
  type Settings,
} from '@modeler/app/settings/store';
import { Row, SectionHeader, SelectControl, ToggleControl } from '@modeler/app/settings/controls';
import type { SettingsSection } from '@modeler/app/settings/sections';
import { settingsView as s } from '@modeler/app/settings/styles';
import { t } from '@modeler/app/i18n';

function useSettings(): {
  settings: Settings;
  update: (partial: Partial<Settings>) => void;
  reset: () => void;
} {
  const settings = useSyncExternalStore(subscribeSettings, getSettings, getSettings);
  return {
    settings,
    update: setSettings,
    reset: resetSettings,
  };
}

function AboutSection() {
  return (
    <>
      <SectionHeader title={t('About')} />

      <Row label={t('Version')} control={<span className={s.valueChip}>{APP_VERSION}</span>} />
      <Row
        label={t('Source code')}
        control={
          <a
            href={URLS.githubRepo}
            target="_blank"
            rel="noreferrer"
            className={s.inlineBtn}
          >
            {t('GitHub ↗')}</a>
        }
      />
      <Row
        label={t('Documentation')}
        control={
          <a href={URLS.docs} target="_blank" rel="noreferrer" className={s.inlineBtn}>
            {t('Docs ↗')}</a>
        }
      />
    </>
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

/** Those of `diagnostics`, what compiling the loaded schemas found wrong, that are about the schema `prefix`. */
function diagnosticsFor(diagnostics: readonly string[], prefix: string): string[] {
  return diagnostics.filter((diagnostic) => diagnostic.startsWith(`[${prefix} `) || diagnostic.startsWith(`[${prefix}]`));
}

/** A change that waits for the next load, and the way to load now. */
function ReloadBanner({ text }: { text: string }) {
  return (
    <div className={`${s.pending} sticky top-0 z-10`}>
      <p className={`${s.rowHelp} flex items-center gap-1.5`}>
        {text}<button
          type="button"
          className={`ms-2 shrink-0 ${s.inlineBtn}`}
          onClick={() => window.location.reload()}
        >
          {t('Reload now')}</button>
      </p>
    </div>
  );
}

function SkillsSection() {
  const { settings, update } = useSettings();
  const disabled = useMemo(() => new Set(settings.disabledSchemas), [settings.disabledSchemas]);
  // A set turned on loads now; one turned off stays loaded until a reload, since reading the study without it would
  // drop its elements.
  // What is loaded is what the open study is read with.
  const modeler = useModeler();
  const { catalog } = useMetamodel(modeler);
  const loaded = useMemo(() => catalog.schemas.map((schema) => schema.prefix), [catalog]);
  const leaving = useMemo(() => loaded.filter((prefix) => disabled.has(prefix)), [loaded, disabled]);
  const [turningOn, setTurningOn] = useState<string>();

  // A required schema's switch is disabled, and it is never stored as off.
  function toggle(prefix: string, on: boolean) {
    const next = new Set(disabled);
    if (on) next.delete(prefix);
    else next.add(prefix);
    update({ disabledSchemas: SCHEMAS.filter((sc) => !sc.required && next.has(sc.prefix)).map((sc) => sc.prefix) });
    if (!on) return;
    setTurningOn(prefix);
    loadEnabledSchemas(modeler)
      .catch((err) => notify('error', t('Could not load it: {reason}', { reason: err instanceof Error ? err.message : String(err) })))
      .finally(() => setTurningOn(undefined));
  }

  return (
    <>
      <SectionHeader title={t('Skills')} />

      {leaving.length > 0 && <ReloadBanner text={t('Turned off after a reload.')} />}

      {SCHEMA_LOAD_FAILURES.map((failure) => (
        <Row
          key={failure.sourceName}
          label={t('{sourceName} (not loaded)', { sourceName: failure.sourceName })}
          help={t("Couldn't be read: {message}", { message: failure.message })}
          control={<i className={`${ICONS.warning} text-danger-600`} title={t('Failed to load')} aria-label={t('Failed to load')} />}
        />
      ))}

      {SCHEMAS.map((schema) => {
        const diagnostics = diagnosticsFor(catalog.diagnostics, schema.prefix);
        const help = schema.description;
        return (
          <Row
            key={schema.prefix}
            label={<span title={help}>{schema.name}{schema.required && <i className={`${ICONS.lock} ms-1.5 text-xs text-ink-faint`} role="img" title="required" aria-label="required" />}</span>}
            help={diagnostics.length > 0 ? diagnostics.join('; ') : undefined}
            control={
              <ToggleControl
                label={t('Load the {name} elements', { name: schema.name })}
                checked={schema.required || !disabled.has(schema.prefix)}
                onChange={(on) => toggle(schema.prefix, on)}
                disabled={schema.required || turningOn !== undefined}
              />
            }
          />
        );
      })}

      {installedSchemas().map(({ skill, model }) => (
        <Row
          key={model.prefix}
          label={<>{model.name}<i className={`${ICONS.lock} ms-1.5 text-xs text-ink-faint`} role="img" title="installed" aria-label="installed" /></>}
          help={t('studyflow skill add {skill}', { skill })}
          control={<ToggleControl label={t('Load the {name} elements', { name: model.name })} checked onChange={() => {}} disabled />}
        />
      ))}
    </>
  );
}

/**
 * The app's own features (`features/index.ts`), a line each: its id, the ids of those it needs, its description, and
 * its switch for the next load, which boot reads. A feature that needs a switched-off one is off with it, its switch
 * held and that need marked until it is on again. A skill's feature that needs one is listed too, its switch always
 * held: it is on while what it needs is.
 */
function AdvancedSection() {
  const { settings, update } = useSettings();
  const states = featureStates();
  const ids = states.filter(({ module }) => !module.skill).map(({ module }) => module.feature.id);
  // What the next load will run with, and whether it differs from what this one runs with.
  const next = resolveFeatures(states.map(({ module }) => module), settings.disabledFeatures);
  const offNext = new Set(next.filter(({ off }) => off).map(({ module }) => module.feature.id));
  const waiting = states.some(({ module, off }) => !!off !== offNext.has(module.feature.id));
  const shown = next.filter(({ module }) => !module.skill || (module.feature.needs ?? []).length > 0);

  // Stored only for the features this build has, so one a later build drops is let go.
  function toggle(id: string, on: boolean) {
    const switchedOff = new Set(settings.disabledFeatures);
    if (on) switchedOff.delete(id);
    else switchedOff.add(id);
    update({ disabledFeatures: ids.filter((other) => switchedOff.has(other)) });
  }

  return (
    <>
      <SectionHeader title={t('Advanced')} />
      {waiting && <ReloadBanner text={t('Applies after a reload.')} />}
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
          {shown.map(({ module: { feature, skill }, off }) => {
            const needs = feature.needs ?? [];
            return (
              <tr key={feature.id} className={s.tableRow}>
                <td className={`${s.cell} ${s.id}`}>
                  {feature.id}
                  {skill && <span className={s.tag}>{t('skill')}</span>}
                </td>
                <td className={`${s.cell} ${s.needs}`}>
                  {needs.map((need, index) => (
                    <Fragment key={need}>
                      {index > 0 && ', '}
                      {offNext.has(need) ? <span className={s.needOff} title={t('Off')}>{need}</span> : need}
                    </Fragment>
                  ))}
                </td>
                <td className={`${s.cell} ${s.description}`} title={feature.description}>{feature.description}</td>
                <td className={`${s.cell} ${s.switchCell}`}>
                  <ToggleControl
                    label={feature.id}
                    checked={!off}
                    onChange={(on) => toggle(feature.id, on)}
                    disabled={!!skill || needs.some((need) => offNext.has(need))}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function PrivacySection() {
  const { reset } = useSettings();
  const modeler = useModeler();
  const [estimate, setEstimate] = useState(() => getStorageEstimate());

  const storageHelp = useMemo(
    () => `${estimate.keys} key${estimate.keys === 1 ? '' : 's'}, ~${formatBytes(estimate.bytes)}`,
    [estimate],
  );

  return (
    <>
      <SectionHeader title={t('Privacy')} />

      <Row
        label={t('Local storage')}
        help={storageHelp}
        control={
          <button
            type="button"
            className={s.inlineBtnDanger}
            onClick={() => {
              if (window.confirm(t('Clear all local data, including settings and the saved study? This cannot be undone.'))) {
                clearAllLocalData();
                // The open study stays on the canvas, in no file: its link is among what was cleared.
                modeler.link.unlink();
                setEstimate(getStorageEstimate());
              }
            }}
          >
            {t('Clear all local data')}</button>
        }
      />

      <Row
        label={t('Reset settings')}
        control={
          <button type="button" className={s.inlineBtn} onClick={reset}>
            {t('Reset to defaults')}</button>
        }
      />
    </>
  );
}

// A feature's pages (a skill's account it signs in to) sit between the app's own and Privacy; Advanced and About stand
// at the sidebar's foot.
const OWN_FIRST: SettingsSection[] = [
  { id: 'editor', label: t('Editor'), icon: 'tabler--pencil', Component: EditorSection },
  { id: 'skills', label: t('Skills'), icon: 'lucide--blocks', Component: SkillsSection },
];
const OWN_LAST: SettingsSection[] = [
  { id: 'privacy', label: t('Privacy'), icon: 'tabler--shield-check', Component: PrivacySection },
];
const FOOT: SettingsSection[] = [
  { id: 'advanced', label: t('Advanced'), icon: 'tabler--toggle-right', Component: AdvancedSection },
  { id: 'about', label: t('About'), icon: 'tabler--info-circle', Component: AboutSection },
];

export function SettingsView({ onClose }: { onClose: () => void }) {
  const TOP = [...OWN_FIRST, ...contributions('settings'), ...OWN_LAST];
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
        <i className={`iconify ${sec.icon} ${s.sidebarItemIcon}`} aria-hidden="true" />
        <span>{sec.label}</span>
      </button>
    </li>
  );

  return (
    <Modal isOpen onClose={onClose} title={t('Settings')} size="xl" testId="settings-view">
      <div className={s.body}>
        <nav className={s.sidebar} aria-label={t('Settings sections')}>
          <ul className={s.sidebarList}>{TOP.map(item)}</ul>
          <ul className={`${s.sidebarList} ${s.sidebarFoot}`}>{FOOT.map(item)}</ul>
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
