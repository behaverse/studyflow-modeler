/** The inverse of core's `bandsOf`: a band shows a participant's name, so editing it renames a participant other tasks may share. */

import { BPMN } from '@core/constants.ts';
import { bandsOf, ensureParticipantsIn, isTypedChoreography } from '@core/model/choreography.ts';
import type { Element, StudyModel } from '@core/model/index.ts';

import { IdGenerator } from '@canvas/study/ids.ts';
import { idsIn, nameOf } from '@canvas/study/elements.ts';
import type { Scene, SceneNode } from '@canvas/study/scene.ts';

export type ParticipantBand = 'top' | 'bottom';

/** The readers this module inverts. */
export { bandsOf, isTypedChoreography };

export function isChoreographyTask(node: SceneNode): boolean {
  return node.type === BPMN.ChoreographyTask;
}

/** May be fewer than two, or none. */
export function participantRefs(task: Element): string[] {
  return idsIn(task.participantRef);
}

export interface BandWrite {
  participant: Element;
  /** Minting the pair is an edit even when the name already matched. */
  minted: boolean;
  renamed: boolean;
}

/** A typed task's top band reads from the task itself, so it is not written (`undefined`). */
export function applyBandName(
  model: StudyModel,
  node: SceneNode,
  band: ParticipantBand,
  name: string,
  ids: IdGenerator,
): BandWrite | undefined {
  const typed = isTypedChoreography(model, node.element);
  if (typed && band === 'top') return undefined;
  const minted = participantRefs(node.element).length < (typed ? 1 : 2);
  const pair = ensureParticipantsIn(model, node.element, ids.minter);
  const participant = band === 'top' ? pair[0] : pair[1];
  const renamed = nameOf(participant) !== name;
  if (renamed) participant.name = name;
  return { participant, minted, renamed };
}

/** Tasks share a participant, so a rename redraws every task that references it; `first` leads. */
export function tasksReferencing(scene: Scene | undefined, participant: Element, first: SceneNode): SceneNode[] {
  const out: SceneNode[] = [first];
  if (!scene) return out;
  for (const element of scene.elementsById.values()) {
    if (element.kind !== 'node' || element === first) continue;
    if (!isChoreographyTask(element)) continue;
    if (participantRefs(element.element).includes(participant.id!)) out.push(element);
  }
  return out;
}
