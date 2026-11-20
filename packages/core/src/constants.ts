export const BPMN = {
  Task: 'bpmn:Task',
  UserTask: 'bpmn:UserTask',
  ScriptTask: 'bpmn:ScriptTask',
  ServiceTask: 'bpmn:ServiceTask',
  ManualTask: 'bpmn:ManualTask',
  SendTask: 'bpmn:SendTask',
  ReceiveTask: 'bpmn:ReceiveTask',
  BusinessRuleTask: 'bpmn:BusinessRuleTask',
  ChoreographyTask: 'bpmn:ChoreographyTask',
  CallActivity: 'bpmn:CallActivity',
  SubProcess: 'bpmn:SubProcess',
  AdHocSubProcess: 'bpmn:AdHocSubProcess',
  Transaction: 'bpmn:Transaction',
  Activity: 'bpmn:Activity',

  StartEvent: 'bpmn:StartEvent',
  EndEvent: 'bpmn:EndEvent',
  IntermediateThrowEvent: 'bpmn:IntermediateThrowEvent',
  IntermediateCatchEvent: 'bpmn:IntermediateCatchEvent',
  BoundaryEvent: 'bpmn:BoundaryEvent',
  Event: 'bpmn:Event',

  ExclusiveGateway: 'bpmn:ExclusiveGateway',
  ParallelGateway: 'bpmn:ParallelGateway',
  InclusiveGateway: 'bpmn:InclusiveGateway',
  ComplexGateway: 'bpmn:ComplexGateway',
  EventBasedGateway: 'bpmn:EventBasedGateway',
  Gateway: 'bpmn:Gateway',

  DataObjectReference: 'bpmn:DataObjectReference',
  DataStoreReference: 'bpmn:DataStoreReference',
  DataObject: 'bpmn:DataObject',
  DataStore: 'bpmn:DataStore',
  Property: 'bpmn:Property',

  SequenceFlow: 'bpmn:SequenceFlow',
  MessageFlow: 'bpmn:MessageFlow',
  Association: 'bpmn:Association',

  Participant: 'bpmn:Participant',
  Lane: 'bpmn:Lane',
  Group: 'bpmn:Group',
  TextAnnotation: 'bpmn:TextAnnotation',

  Process: 'bpmn:Process',
  Collaboration: 'bpmn:Collaboration',
  Definitions: 'bpmn:Definitions',
  ExtensionElements: 'bpmn:ExtensionElements',

  FlowElement: 'bpmn:FlowElement',
  FlowElementsContainer: 'bpmn:FlowElementsContainer',
  FlowNode: 'bpmn:FlowNode',
  RootElement: 'bpmn:RootElement',
} as const;

/** The sub-processes: the activities that hold a flow of their own. */
export const SUB_PROCESS_TYPES: ReadonlySet<string> = new Set([BPMN.SubProcess, BPMN.AdHocSubProcess, BPMN.Transaction]);

/** Every gateway. */
export const GATEWAY_TYPES: ReadonlySet<string> = new Set([
  BPMN.ExclusiveGateway, BPMN.ParallelGateway, BPMN.InclusiveGateway, BPMN.ComplexGateway, BPMN.EventBasedGateway,
]);

/** The data a diagram draws: a data object and a data store, and a reference to either. */
export const DATA_TYPES: ReadonlySet<string> = new Set([BPMN.DataObjectReference, BPMN.DataStoreReference, BPMN.DataObject, BPMN.DataStore]);

/** What frames a flow rather than sits in it: a pool, and the lanes that divide it. */
export const FRAME_TYPES: ReadonlySet<string> = new Set([BPMN.Participant, BPMN.Lane]);

/** Namespaces that are not element extensions, so `isExtensionPrefix` rejects them (unrelated to a schema's `required` flag); `prov` is here because a per-element `prov:Activity` is a runner's stamp on the element, not its wrapper. */
export const NON_EXTENSION_PREFIXES = new Set(['bpmn', 'bpmndi', 'dc', 'di', 'xsi', 'xml', 'prov']);
