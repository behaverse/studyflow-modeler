import path from 'node:path';

/**
 * Where Studyflow keeps things on this machine. The CLI's entry (`cli.ts`) works it out once from the environment and
 * hands each path to what uses it; nothing else reads `STUDYFLOW_HOME` or the user's home.
 */
export type Home = {
  /** The plugins installed with `studyflow plugin add`, a folder each: `$STUDYFLOW_HOME/plugins` (`~/.studyflow/plugins`). */
  plugins: string;
  /** The schemas `studyflow ui` serves the modeler unless `--schemas` names other ones: `$STUDYFLOW_HOME/schemas`. */
  schemas: string;
  /** The files `studyflow ui` opened lately: `$STUDYFLOW_HOME/recent.json`. */
  recent: string;
  /** Where a run with no repository of its own gets one, named by its id: always `~/.studyflow/runs`. */
  runs: string;
  /** The desktop app's own Chromium profile: always `~/.studyflow/chromium`. */
  profile: string;
};

/** The home `env` and the user's home folder (`userHome`) give. */
export function homeOf(env: { STUDYFLOW_HOME?: string }, userHome: string): Home {
  const own = path.join(userHome, '.studyflow');
  const home = env.STUDYFLOW_HOME || own;
  return {
    plugins: path.join(home, 'plugins'),
    schemas: path.join(home, 'schemas'),
    recent: path.join(home, 'recent.json'),
    runs: path.join(own, 'runs'),
    profile: path.join(own, 'chromium'),
  };
}
