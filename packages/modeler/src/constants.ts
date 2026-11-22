export const APP_NAME = 'Studyflow Modeler';

export const URLS = {
  githubRepo: 'https://github.com/behaverse/studyflow-modeler',
  docs: './docs',
  /** What FEEL a study writes and the runtimes run, with the standard it comes from: the published docs' Expressions,
   *  so the link holds wherever the modeler is served, the dev server too, which serves no docs. */
  feel: 'https://behaverse.org/studyflow-modeler/docs/reference.html#expressions',
} as const;

const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPad|iPhone|iPod/.test(navigator.platform);

/** Prefix for the modifier the shortcuts below use, so labels read native on either platform. */
export const MOD_LABEL = IS_MAC ? '⌘' : 'Ctrl+';
