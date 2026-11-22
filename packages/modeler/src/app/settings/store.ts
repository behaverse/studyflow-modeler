import {
  clearOwnedKeys,
  jsonCodec,
  persisted,
  STORAGE_KEYS,
  storageEstimate,
  type WriteResult,
} from '@core/storage';
import { cell } from '@modeler/app/cell';
import { notify } from '@modeler/app/noticeStore';
import { browserLinkStore } from '@modeler/app/diagram/handleStore';
import { forgetRecentFiles } from '@modeler/app/diagram/recentFiles';

type DiagramAutoSave = 'off' | 'local';

export type Settings = {
  diagramAutoSave: DiagramAutoSave;
  /** Write edits straight back into the linked file. Does nothing until a file is linked. */
  autoSaveToFile: boolean;
  /** Whether a drag lands on the 10-unit grid; alignment snapping wins inside its own threshold either way. */
  snapToGrid: boolean;
  /** Moddle prefixes of the shipped schemas the user turned off; a required one is never among them. */
  disabledSchemas: string[];
  /** The ids of the app's features the user turned off (`features/index.ts`); boot reads them, so a change waits for a reload. */
  disabledFeatures: string[];
  /** The Add panel's entries pinned to the tools, by id (`features/palette/catalog.ts`), in the order they were pinned. */
  pinnedTools: string[];
  /** The inspector, open beside the canvas. Closed, a selected step shows the inline inspector on the canvas instead. */
  showInspector: boolean;
};

const DEFAULT_SETTINGS: Settings = {
  diagramAutoSave: 'local',
  autoSaveToFile: true,
  snapToGrid: true,
  disabledSchemas: [],
  disabledFeatures: [],
  pinnedTools: [],
  showInspector: false,
};

/** The settings the user changed: one left at its default is not stored, so a later default reaches whoever never
 * changed it. */
function changedSettings(settings: Settings): Partial<Settings> {
  return Object.fromEntries(Object.entries(DEFAULT_SETTINGS)
    .filter(([key, fallback]) => JSON.stringify(settings[key as keyof Settings]) !== JSON.stringify(fallback))
    .map(([key]) => [key, settings[key as keyof Settings]]));
}

const settingsStore = persisted<Partial<Settings>>(
  STORAGE_KEYS.settings,
  jsonCodec<Partial<Settings>>(),
  {},
);

function loadSettings(): Settings {
  return { ...DEFAULT_SETTINGS, ...settingsStore.load() };
}

/** The settings the page goes by: what the browser stores, or for this session alone where it stores none. */
const settings = cell<Settings>(loadSettings());
/** The last write was not stored. Said once, until one is stored again. */
const unstored = cell(false);

// Another tab changed them.
settingsStore.subscribe(() => settings.set(loadSettings()));

function write(next: Settings): Settings {
  const result: WriteResult = settingsStore.save(changedSettings(next));
  if (result !== 'ok' && !unstored.get()) {
    notify('warning',
      'Settings could not be saved: ' +
      (result === 'quota'
        ? 'browser storage is full. Free space from Settings > Privacy > Clear all local data.'
        : 'this browser blocks local storage. Allow it for this site to keep these settings. Until then, changes apply to this session only.'));
  }
  unstored.set(result !== 'ok');
  // Stored or not, the page goes by them: the control the user just clicked has to reflect the click.
  settings.set(next);
  return next;
}

export function getSettings(): Settings {
  return settings.get();
}

export function setSettings(partial: Partial<Settings>): Settings {
  return write({ ...settings.get(), ...partial });
}

export function resetSettings(): Settings {
  return write({ ...DEFAULT_SETTINGS });
}

export function subscribeSettings(listener: () => void): () => void {
  return settings.subscribe(listener);
}

export function getStorageEstimate(): { keys: number; bytes: number } {
  return storageEstimate();
}

export function clearAllLocalData(): void {
  clearOwnedKeys();
  // The handles of the linked file and of the recent ones live in IndexedDB, which `clearOwnedKeys` cannot reach.
  void browserLinkStore.forget();
  void forgetRecentFiles();
  write({ ...DEFAULT_SETTINGS });
}
