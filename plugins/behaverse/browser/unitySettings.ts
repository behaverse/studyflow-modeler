import SETTINGS from '@plugins/behaverse/unity.json';

type Settings = Record<string, unknown>;

/** The settings a study writes under BDM's names: the build's own name for each, and the instruments it applies it to.
 * The local runner reads the same table, and `run_seed` is the third, the running timeline's `Seed`. */
const SHARED = new Map(Object.entries(SETTINGS));
const SHARED_NAMES = new Map(Object.entries(SETTINGS).map(([name, { unity }]) => [unity, name]));

const isMapping = (value: unknown): value is Settings => !!value && typeof value === 'object' && !Array.isArray(value);

/** The Parameters in the build's own names, as the local runner's `game_config` (unity.py) writes them. A setting the
 * build would not apply is refused, never ignored; `outside`: the answers come from outside the build. */
export function gameConfig(taskId: string, instrument: string, timeline: string, parameters: Settings, outside: boolean): Settings {
  const refused = (why: string) => new Error(`behaverse:Task '${taskId}': ${why}.`);

  const named = (word: string): string => {
    const shared = SHARED_NAMES.get(word);
    if (shared) throw refused(`write ${shared}, not ${word}: the runner translates it for the build`);
    return SHARED.get(word)?.unity ?? word;
  };

  /** `within` is the key `value` is under. A text that is a setting's name refers to it (`Reference`, `ParameterName`). */
  const translated = (value: unknown, within: string): unknown => {
    if (Array.isArray(value)) return value.map((item) => translated(item, within));
    if (typeof value === 'string') return named(value);
    return isMapping(value) ? translatedIn(value, within) : value;
  };
  const translatedIn = (settings: Settings, within: string): Settings => {
    if ('run_seed' in settings) throw refused('run_seed is the run\'s setting: write it beside timeline, at the top of the Parameters');
    for (const name of SHARED.keys()) {
      const why = name in settings ? unapplied(name, instrument, settings, within, outside) : '';
      if (why) throw refused(why);
    }
    return Object.fromEntries(Object.entries(settings).map(([key, value]) => [named(key), translated(value, key)]));
  };

  const { run_seed: seed, ...rest } = parameters;
  for (const [name, definition] of Object.entries(isMapping(rest.Timelines) ? rest.Timelines : {})) {
    if (isMapping(definition) && 'Seed' in definition) {
      throw refused(`write run_seed beside timeline, not Seed on timeline ${name}: the runner translates it for the build`);
    }
  }
  const config = translatedIn(rest, '');
  if (!('run_seed' in parameters)) return config;
  // The build holds a seed in 32 bits, as `|` does.
  if (typeof seed !== 'number' || (seed | 0) !== seed) throw refused(`run_seed is a whole number of 32 bits, not ${String(seed)}`);
  const timelines = (config.Timelines ?? {}) as Record<string, Settings>;
  return { ...config, Timelines: { ...timelines, [timeline]: { ...timelines[timeline], Seed: seed } } };
}

/** Why the build would not apply the setting `name` written among the settings `beside` it; empty when it would. */
function unapplied(name: string, instrument: string, beside: Settings, within: string, outside: boolean): string {
  if (!SHARED.get(name)?.instruments.includes(instrument)) return `the Unity build has no ${name} for ${instrument}`;
  if (within !== 'Parameters') return `${name} is the setting of a block or a trial: write it under its Parameters`;
  if (name === 'response_window_duration') {
    if (instrument === 'NB' && !(beside.PlayerPaced === true && beside.UseNonMatchButton === true)) {
      return 'an N-back item takes a response for stimulus_duration + InterStimulusInterval; response_window_duration '
        + 'applies only beside PlayerPaced: true and UseNonMatchButton: true';
    }
    if ((instrument === 'RE' || instrument === 'SART') && !outside) {
      return 'a letter takes a response for stimulus_duration + InterStimulusInterval; response_window_duration applies '
        + 'only when the answers come from outside the build';
    }
  }
  return '';
}
