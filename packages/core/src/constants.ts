/** A type joins its map when the code first names it; a spec holds each entry to its package's schema. */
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

/** BPMN's diagram interchange: a shape or an edge for each element drawn. */
export const BPMNDI = {
  BPMNDiagram: 'bpmndi:BPMNDiagram',
  BPMNPlane: 'bpmndi:BPMNPlane',
  BPMNShape: 'bpmndi:BPMNShape',
  BPMNEdge: 'bpmndi:BPMNEdge',
  BPMNLabel: 'bpmndi:BPMNLabel',
} as const;

/** The required plugin's own types (`plugins/studyflow/studyflow.moddle.yaml`). */
export const STUDYFLOW = {
  Study: 'studyflow:Study',
  StartEvent: 'studyflow:StartEvent',
  EndEvent: 'studyflow:EndEvent',
  SequenceFlow: 'studyflow:SequenceFlow',
  Actor: 'studyflow:Actor',
  Schema: 'studyflow:Schema',
  Parameters: 'studyflow:Parameters',
  ItemTypeEnum: 'studyflow:ItemTypeEnum',
} as const;

/** A record of the trail is a `prov:Activity` (`plugins/studyflow/prov.moddle.yaml`). */
export const PROV = {
  Activity: 'prov:Activity',
} as const;

/** The activities that hold a flow of their own. */
export const SUB_PROCESS_TYPES: ReadonlySet<string> = new Set([BPMN.SubProcess, BPMN.AdHocSubProcess, BPMN.Transaction]);

export const GATEWAY_TYPES: ReadonlySet<string> = new Set([
  BPMN.ExclusiveGateway, BPMN.ParallelGateway, BPMN.InclusiveGateway, BPMN.ComplexGateway, BPMN.EventBasedGateway,
]);

export const DATA_TYPES: ReadonlySet<string> = new Set([BPMN.DataObjectReference, BPMN.DataStoreReference, BPMN.DataObject, BPMN.DataStore]);

/** A pool and its lanes frame a flow rather than sit in it. */
export const FRAME_TYPES: ReadonlySet<string> = new Set([BPMN.Participant, BPMN.Lane]);

/** Prefixes `isExtensionPrefix` rejects: `prov` too, since a per-element `prov:Activity` is a runner's stamp, not a wrapper. */
export const NON_EXTENSION_PREFIXES = new Set(['bpmn', 'bpmndi', 'dc', 'di', 'xsi', 'xml', 'prov']);

/** What a picture that carries a study's `.studyflow.yaml` names it by. */
export const STUDY_MIME_TYPE = 'application/vnd.studyflow+yaml';
