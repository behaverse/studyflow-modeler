/**
 * What a section of the inspector shows below its attribute fields. Each files under a category the schemas declare,
 * and draws for the inspected element when it applies to it, nothing otherwise. The modeler's own are listed here; a
 * plugin adds more in its `modeler.ts` (`sections`).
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
  { name: 'state', category: 'Execution', Section: StateSection },
  { name: 'dataStores', category: 'Execution', Section: DataStoresSection },
  { name: 'dataStore', category: 'Data', Section: DataStoreReferenceSection },
  { name: 'inputs', category: 'Execution', Section: () => <DataFlowSection direction="input" /> },
  { name: 'outputs', category: 'Execution', Section: () => <DataFlowSection direction="output" /> },
  { name: 'loop', category: 'Execution', Section: LoopSection },
  { name: 'participants', category: 'General', Section: ChoreographyParticipantsSection },
  { name: 'actorKind', category: 'General', Section: ActorKindSection },
  { name: 'transformation', category: 'General', Section: WireTransformationSection },
  { name: 'message', category: 'General', Section: MessageSection },
];

/** All of them, in the order a section shows them: the inspector's own, then those the features that are on give. */
export function inspectorSections(): InspectorSection[] {
  return [...OWN, ...contributions('sections')];
}
