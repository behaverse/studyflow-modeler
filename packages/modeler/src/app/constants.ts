export const APP_NAME = 'Studyflow Modeler';

export const URLS = {
  githubRepo: 'https://github.com/behaverse/studyflow-modeler',
  docs: './docs',
  site: 'https://behaverse.org/studyflow-modeler/',
  /** The published docs, since the dev server serves none. */
  feel: 'https://behaverse.org/studyflow-modeler/docs/reference.html#expressions',
} as const;

const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPad|iPhone|iPod/.test(navigator.platform);

/** Reads native on either platform. */
export const MOD_LABEL = IS_MAC ? '⌘' : 'Ctrl+';
