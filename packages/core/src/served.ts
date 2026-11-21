/**
 * What the desktop app's server (`packages/desktop`, behind `studyflow ui`) and the page it serves, the modeler, agree
 * on: two lists and a header. The server serves the lists beside the app; where nothing does (the web app, the dev
 * server), the page finds neither.
 */

/** The schemas of the skills installed beside the CLI (`studyflow skill add`), as JSON: a {@link ServedSchema} each. */
export const INSTALLED_SKILLS_LIST = 'installed-skills.json';

/** An installed skill's schema, as the list holds it: the skill, and the schema's file as its text. */
export type ServedSchema = {
  /** The skill's name, and what it says of itself. */
  skill: string;
  description: string;
  /** The schema's file under its skill (`lab/lab.moddle.yaml`), and that file's text. */
  schema: string;
  source: string;
};

/** The files `studyflow ui` opened lately, as JSON: a {@link ServedRecent} each. A DELETE from the page forgets them. */
export const RECENT_FILES_LIST = 'recent.json';

/** A file opened lately, as the list holds it: the path the server serves it at, its name, and when it was opened (ms
 * since the epoch). */
export type ServedRecent = { url: string; name: string; openedAt: number };

/** As many recent files as the modeler's New dialog lists, so as many as the server keeps and as a browser keeps. */
export const MAX_RECENT = 5;

/**
 * The header that carries a served file's time of change, in ms, on every read and write of a file the server serves
 * from disk: the modeler links the file it opened when it sees this, saves back with a PUT, and compares it to tell a
 * change made elsewhere.
 */
export const MODIFIED_HEADER = 'x-studyflow-modified';
