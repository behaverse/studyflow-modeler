import path from 'node:path';

/** Worked out once by `cli.ts`; nothing else reads `STUDYFLOW_HOME` or the user's home. */
export type Home = {
  /** What `studyflow plugin add` installed, a folder each. */
  plugins: string;
  /** What `studyflow ui` serves unless `--schemas` names another folder. */
  schemas: string;
  /** The files `studyflow ui` opened lately. */
  recent: string;
  /** Where a run with no repository of its own gets one, whatever `STUDYFLOW_HOME` says. */
  runs: string;
  /** The desktop app's Chromium profile, whatever `STUDYFLOW_HOME` says. */
  profile: string;
};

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
