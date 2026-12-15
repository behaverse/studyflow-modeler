import type { ComponentType } from 'react';
import { DataFlowSection } from '@modeler/features/inspector/dataFlow';
import { LoopSection } from '@modeler/features/inspector/loop';
import { MessageSection } from '@modeler/features/inspector/message';
import { ActorKindSection, ChoreographyParticipantsSection } from '@modeler/features/inspector/participants';
import { DataStoreReferenceSection, DataStoresSection, StateSection } from '@modeler/features/inspector/state';
import { WireTransformationSection } from '@modeler/features/inspector/transformation';

/** Drawn below a category's attribute fields, in this order; each draws nothing for an element it does not apply to. */
export const SECTIONS: { name: string; category: string; Section: ComponentType<{ element: any }> }[] = [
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
