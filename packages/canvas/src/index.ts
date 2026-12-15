/** The package's whole surface, types included: the modeler imports only this (lint-enforced); the canvas's own specs may reach in. */

export { Canvas, type CanvasEvents, type CanvasOptions, type CanvasViewbox, type Insets } from './Canvas.ts';
export { Study, type ChangedIds, type OpenOptions, type StudyChange, type StudyResult, type Verdict } from './study/Study.ts';
export { renderSvg, type RenderSvgOptions } from './render/renderSvg.ts';
export { INK } from './view/theme.ts';
export { LABEL_FONT } from './render/labels.ts';
export type { ElementRecord } from './study/records.ts';
export type { AttributeRecord } from './study/attributes.ts';
export type { NewElement, NewShape } from './study/prototype.ts';
export type { Catalog, CatalogTemplate, CatalogType } from './study/catalog.ts';
export type { StudyTool, ToolResult } from './study/tools.ts';
export type { ImportOptions } from './study/import.ts';
export type { LayoutFormat } from './study/layout/index.ts';
export type { Bounds, Font, FontPatch, Point, TextAlign } from './study/scene.ts';
export type { IconDef, IconResolver } from './render/icons.ts';
