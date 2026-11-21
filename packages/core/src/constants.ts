/**
 * BPMN's types as the code names them, each once: `BPMN.Task` is `'bpmn:Task'`. A type joins the list when the code
 * first names it; a spec holds every entry to BPMN's own packages (`notation/bpmn.ts`).
 */
export const BPMN = {
  Task: 'bpmn:Task',
  UserTask: 'bpmn:UserTask',
  ScriptTask: 'bpmn:ScriptTask',
  ServiceTask: 'bpmn:ServiceTask',
  ManualTask: 'bpmn:ManualTask',
  SendTask: 'bpmn:SendTask',
  ReceiveTask: 'bpmn:ReceiveTask',
  BusinessRuleTask: 'bpmn:BusinessRuleTask',
  CallActivity: 'bpmn:CallActivity',
  SubProcess: 'bpmn:SubProcess',
  AdHocSubProcess: 'bpmn:AdHocSubProcess',
  Transaction: 'bpmn:Transaction',
  Activity: 'bpmn:Activity',
  StandardLoopCharacteristics: 'bpmn:StandardLoopCharacteristics',
  MultiInstanceLoopCharacteristics: 'bpmn:MultiInstanceLoopCharacteristics',

  ChoreographyTask: 'bpmn:ChoreographyTask',
  SubChoreography: 'bpmn:SubChoreography',
  CallChoreography: 'bpmn:CallChoreography',
  ChoreographyActivity: 'bpmn:ChoreographyActivity',

  StartEvent: 'bpmn:StartEvent',
  EndEvent: 'bpmn:EndEvent',
  IntermediateThrowEvent: 'bpmn:IntermediateThrowEvent',
  IntermediateCatchEvent: 'bpmn:IntermediateCatchEvent',
  BoundaryEvent: 'bpmn:BoundaryEvent',
  CatchEvent: 'bpmn:CatchEvent',
  ThrowEvent: 'bpmn:ThrowEvent',
  Event: 'bpmn:Event',

  MessageEventDefinition: 'bpmn:MessageEventDefinition',
  TimerEventDefinition: 'bpmn:TimerEventDefinition',
  ConditionalEventDefinition: 'bpmn:ConditionalEventDefinition',
  SignalEventDefinition: 'bpmn:SignalEventDefinition',
  ErrorEventDefinition: 'bpmn:ErrorEventDefinition',
  EscalationEventDefinition: 'bpmn:EscalationEventDefinition',
  CompensateEventDefinition: 'bpmn:CompensateEventDefinition',
  CancelEventDefinition: 'bpmn:CancelEventDefinition',
  LinkEventDefinition: 'bpmn:LinkEventDefinition',
  TerminateEventDefinition: 'bpmn:TerminateEventDefinition',
  EventDefinition: 'bpmn:EventDefinition',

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
  DataInput: 'bpmn:DataInput',
  DataOutput: 'bpmn:DataOutput',
  InputSet: 'bpmn:InputSet',
  OutputSet: 'bpmn:OutputSet',
  InputOutputSpecification: 'bpmn:InputOutputSpecification',
  DataInputAssociation: 'bpmn:DataInputAssociation',
  DataOutputAssociation: 'bpmn:DataOutputAssociation',
  DataAssociation: 'bpmn:DataAssociation',
  ItemAwareElement: 'bpmn:ItemAwareElement',

  SequenceFlow: 'bpmn:SequenceFlow',
  MessageFlow: 'bpmn:MessageFlow',
  Association: 'bpmn:Association',

  Participant: 'bpmn:Participant',
  Lane: 'bpmn:Lane',
  LaneSet: 'bpmn:LaneSet',
  Group: 'bpmn:Group',
  TextAnnotation: 'bpmn:TextAnnotation',
  Artifact: 'bpmn:Artifact',

  Process: 'bpmn:Process',
  Collaboration: 'bpmn:Collaboration',
  Choreography: 'bpmn:Choreography',
  ItemDefinition: 'bpmn:ItemDefinition',
  Message: 'bpmn:Message',
  Error: 'bpmn:Error',
  Definitions: 'bpmn:Definitions',
  ExtensionElements: 'bpmn:ExtensionElements',

  Documentation: 'bpmn:Documentation',
  Expression: 'bpmn:Expression',
  FormalExpression: 'bpmn:FormalExpression',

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
