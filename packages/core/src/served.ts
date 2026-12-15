/** Shared by the desktop app's server and the modeler; where nothing serves these (the web app), the page finds none. */

/** `studyflow ui --schemas`, laid out as the schemas repository's `studyflow` folder: the core at its root, the rest in
 * `plugins/`. */
export const LOCAL_SCHEMAS = 'local-schemas/';

/** The plugins installed beside the CLI (`studyflow plugin add`). */
export const INSTALLED_PLUGINS_LIST = 'installed-plugins.json';

export type ServedSchema = {
  plugin: string;
  description: string;
  /** The path under the plugin (`lab/lab.moddle.yaml`). */
  schema: string;
  source: string;
};

/** A DELETE from the page forgets them. */
export const RECENT_FILES_LIST = 'recent.json';

/** `openedAt` is in ms since the epoch. */
export type ServedRecent = { url: string; name: string; openedAt: number };

/** As many as the New Study dialog lists, so the server and a browser keep as many. */
export const MAX_RECENT = 5;

/** A served file's time of change in ms: the modeler links a file sent with it, and compares it to see a change made
 * elsewhere. */
export const MODIFIED_HEADER = 'x-studyflow-modified';
