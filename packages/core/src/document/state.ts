import { STUDYFLOW } from '@core/constants';
import { isElement, type Element, type StudyModel, type Value } from '@core/model/index';
import type { StateTree } from '@core/model/state';

/**
 * BPMN XML keeps the run state as a JSON text on the `studyflow:Study`; a `.studyflow.yaml` keeps it as its top-level
 * `state:`.
 */

function parsed(raw: unknown): StateTree {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const tree = JSON.parse(raw);
    return tree && typeof tree === 'object' && !Array.isArray(tree) ? tree : {};
  } catch {
    return {};
  }
}

/** The primary root's tree; every Study's text is dropped. */
export function liftState(model: StudyModel): void {
  const tree = parsed(model.studyOf(model.primaryRoot())?.state);
  for (const element of model.all()) if (element.type === STUDYFLOW.Study) delete element.state;
  if (Object.keys(tree).length > 0) model.study.state = tree;
}

/** On the primary root's Study, one added last among its extension elements when it has none. */
export function lowerState(model: StudyModel): void {
  const tree = model.study.state;
  const root = model.primaryRoot();
  if (!tree || Object.keys(tree).length === 0 || !root) return;
  const entries = root.type === STUDYFLOW.Study ? [root] : extensionsOf(root);
  let study = entries.find((entry): entry is Element => isElement(entry) && entry.type === STUDYFLOW.Study);
  if (!study) entries.push(study = { type: STUDYFLOW.Study });
  study.state = JSON.stringify(tree);
}

function extensionsOf(element: Element): Value[] {
  const holder = isElement(element.extensionElements) ? element.extensionElements : element;
  const key = holder === element ? 'extensionElements' : 'values';
  if (!Array.isArray(holder[key])) holder[key] = [];
  return holder[key] as Value[];
}
