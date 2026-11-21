/**
 * What the desktop app's server (`packages/desktop`, behind `studyflow ui`) and the page it serves, the modeler, both
 * name. The server serves the two lists beside the app; where nothing does (the web app, the dev server), the page
 * finds neither.
 */

/** The schemas of the skills installed beside the CLI (`studyflow skill add`), as JSON. */
export const INSTALLED_SKILLS_LIST = 'installed-skills.json';

/** The files `studyflow ui` opened lately, as JSON; a DELETE from the page forgets them. */
export const RECENT_FILES_LIST = 'recent.json';

/**
 * The header that carries a served file's time of change, in ms, on every read and write of a file the server serves
 * from disk: the modeler links the file it opened when it sees this, saves back with a PUT, and compares it to tell a
 * change made elsewhere.
 */
export const MODIFIED_HEADER = 'x-studyflow-modified';
