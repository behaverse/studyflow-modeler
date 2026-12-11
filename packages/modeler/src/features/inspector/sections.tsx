/**
 * The inspector's sections: what a tab shows below its attribute fields. Each files under a tab, a category the
 * schemas declare, and draws for the inspected element when it applies to it, nothing otherwise. The modeler's own
 * are listed here; a plugin adds more in its `modeler.ts` (`sections`).
 */
import type { InspectorSection } from '@modeler/app/feature';
import { DataFlowSection } from '@modeler/features/inspector/dataFlow';
import { LoopSection } from '@modeler/features/inspector/loop';
import { MessageSection } from '@modeler/features/inspector/message';
import { ActorKindSection, ChoreographyParticipantsSection } from '@modeler/features/inspector/participants';
import { DataStoreReferenceSection, DataStoresSection, StateSection } from '@modeler/features/inspector/state';
import { WireTransformationSection } from '@modeler/features/inspector/transformation';
import { contributions } from '@modeler/app/features';

const OWN: InspectorSection[] = [
  { name: 'state', tab: 'Execution', Section: StateSection },
  { name: 'dataStores', tab: 'Execution', Section: DataStoresSection },
  { name: 'dataStore', tab: 'Data', Section: DataStoreReferenceSection },
  { name: 'inputs', tab: 'Execution', Section: () => <DataFlowSection direction="input" /> },
  { name: 'outputs', tab: 'Execution', Section: () => <DataFlowSection direction="output" /> },
  { name: 'loop', tab: 'Execution', Section: LoopSection },
  { name: 'participants', tab: 'General', Section: ChoreographyParticipantsSection },
  { name: 'actorKind', tab: 'General', Section: ActorKindSection },
  { name: 'transformation', tab: 'General', Section: WireTransformationSection },
  { name: 'message', tab: 'General', Section: MessageSection },
];

/** Every section, in the order a tab shows them: the inspector's own, then those the features that are on give. */
export function inspectorSections(): InspectorSection[] {
  return [...OWN, ...contributions('sections')];
}
