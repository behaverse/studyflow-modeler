import { BPMN } from '@core/constants';
import { sha256Hex } from '@core/digest';
import { idOf, isElement, StudyModel, type Element, type Value } from '@core/model/index';

/**
 * A pasted image is a text annotation of this `textFormat` whose `text` names its bytes. It is no part of the
 * protocol: only a `.studyflow.png` keeps it.
 */
const FORMAT = 'image/png';

export function pastedImageAttributes(id: string): { text: string; textFormat: string } {
  return { text: id, textFormat: FORMAT };
}

export function isPastedImage(value: Value | undefined): value is Element {
  return isElement(value) && value.type === BPMN.TextAnnotation && value.textFormat === FORMAT;
}

/** By content, so an image pasted twice is one, and a copy pasted into another study names no other image there. */
export async function pastedImageId(png: Uint8Array): Promise<string> {
  return `sha256-${(await sha256Hex(png)).slice(0, 16)}`;
}

export function pastedImageIds(model: StudyModel): Set<string> {
  const ids = new Set<string>();
  for (const element of model.elements()) if (isPastedImage(element) && typeof element.text === 'string') ids.add(element.text);
  return ids;
}

/** As every file but a `.studyflow.png` holds it. */
export function withoutPastedImages(model: StudyModel): StudyModel {
  const images = new Set<string>();
  for (const element of model.elements()) if (isPastedImage(element)) images.add(element.id!);
  if (images.size === 0) return model;

  const dropped = new Set(images);
  const goes = (value: Value): boolean => {
    if (isPastedImage(value)) return true;
    if (!isElement(value) || value.type !== BPMN.Association) return false;
    const links = images.has(idOf(value.sourceRef) ?? '') || images.has(idOf(value.targetRef) ?? '');
    if (links && value.id) dropped.add(value.id);
    return links;
  };
  const kept = (value: Value): Value => {
    if (Array.isArray(value)) return value.filter((item) => !goes(item)).map(kept);
    if (!isElement(value)) return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, kept(item as Value)])) as Element;
  };
  const roots = model.study.roots.map((root) => kept(root) as Element);
  const layout = Object.fromEntries(Object.entries(model.study.layout).filter(([id]) => !dropped.has(id)));
  return new StudyModel({ ...model.study, roots, layout }, model.metamodel);
}
