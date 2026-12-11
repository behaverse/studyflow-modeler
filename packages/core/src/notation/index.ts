/**
 * The schema language's surface. `loader` parses each plugin's YAML once and `loadSchemas` picks the enabled ones;
 * `metamodelOf` (`model/packages.ts`) compiles those into the metamodel a study is read with, whose `catalog`
 * (`buildCatalog`) is what every module asks about a schema type.
 */

export * from '@core/notation/types';
export { buildCatalog } from '@core/notation/compile';
// Type-only: `buildCatalog` is the sole way to make one, so `register` stays out of reach.
export type { TypeCatalog } from '@core/notation/query';
export { HIDDEN_SCHEMA_TYPES, humanizeLabel, isImageIcon } from '@core/notation/palette';
export { BPMN_ANCESTORS, bpmnSelfAndAncestors, isBpmnSubtypeOf } from '@core/notation/bpmn';
