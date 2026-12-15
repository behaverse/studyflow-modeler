import { isElement, type Element, type StudyModel } from '@core/model/index.ts';
import type { Commit } from '@canvas/study/mutator.ts';
import type { Drawable, Scene } from '@canvas/study/scene.ts';
import type { ChangedIds } from '@canvas/study/Study.ts';

export function idsOf({ added, changed, removed }: Commit): ChangedIds {
  const ids = (elements: readonly { id: string }[]): string[] => elements.map((element) => element.id);
  return { added: ids(added), changed: ids(changed), removed: ids(removed) };
}

/** Everything both scenes hold counts as changed, the root included. */
export function sceneIds(before: Scene, after: Scene): ChangedIds {
  const drawables = (scene: Scene): Drawable[] => [...scene.elementsById.values()].filter((element): element is Drawable => element.kind !== 'label');
  const kept = drawables(after).filter((element) => before.elementsById.has(element.id));
  return idsOf({
    added: drawables(after).filter((element) => !before.elementsById.has(element.id)),
    changed: [after.rootElement, ...kept],
    removed: drawables(before).filter((element) => !after.elementsById.has(element.id)),
  });
}

/** The root changes too when the run state moved. */
function diff(was: ReadonlyMap<string, string>, is: ReadonlyMap<string, string>, root: string | undefined, stateMoved: boolean): ChangedIds {
  const changed = [...is].filter(([id, text]) => was.has(id) && was.get(id) !== text).map(([id]) => id);
  return {
    added: [...is.keys()].filter((id) => !was.has(id)),
    changed: root && stateMoved && !changed.includes(root) ? [...changed, root] : changed,
    removed: [...was.keys()].filter((id) => !is.has(id)),
  };
}

/** An element changes when its text does, what it holds included. */
export function revisedIds(before: StudyModel, after: StudyModel): ChangedIds {
  const spelled = (model: StudyModel): Map<string, string> => new Map([...model.elements()].map((element) => [element.id!, JSON.stringify(element)]));
  return diff(spelled(before), spelled(after), after.primaryRoot()?.id, JSON.stringify(before.study.state) !== JSON.stringify(after.study.state));
}

/** A value's text with every object's keys in order, so two spellings of one version read the same. */
function canonical(value: unknown, self?: Element): string {
  return JSON.stringify(value, (_key, held: unknown) => {
    // A change inside a container is the contained element's, not the container's: one it names is its id, a list is left out.
    if (held !== self && isElement(held) && typeof held.id === 'string') return `#${held.id}`;
    if (Array.isArray(held) && held.length > 0 && held.every((item) => isElement(item) && typeof item.id === 'string')) return undefined;
    if (!held || typeof held !== 'object' || Array.isArray(held)) return held;
    return Object.fromEntries(Object.entries(held).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  });
}

/** An element changes when its own text or its drawing does, not when what it contains does. */
export function versionIds(before: StudyModel, after: StudyModel): ChangedIds {
  const spelled = (model: StudyModel): Map<string, string> => new Map([...model.elements()]
    .filter((element) => typeof element.id === 'string')
    .map((element) => [element.id!, `${canonical(element, element)} ${canonical(model.study.layout[element.id!] ?? null)}`]));
  return diff(spelled(before), spelled(after), after.primaryRoot()?.id, canonical(before.study.state ?? {}) !== canonical(after.study.state ?? {}));
}

/** A nested element with an id is spelled as that id; `''` holds the study's definitions and run state. */
export function textsOf(model: StudyModel): Map<string, string> {
  const texts = new Map<string, string>([['', JSON.stringify([model.study.definitions, model.study.state ?? null])]]);
  for (const element of model.elements()) {
    texts.set(element.id!, JSON.stringify(element, (key, value) => (key !== '' && isElement(value) && typeof value.id === 'string' ? `#${value.id}` : value)));
  }
  return texts;
}
