/**
 * The app's own features, in the order they depend on each other: each is the `index.ts` of a folder here, and a
 * feature another needs comes before it. The entry (`index.tsx`) hands boot this list and the plugins' features; the
 * core reads none of it but the type of the bus's commands below.
 */

import type { CORE_BUS } from '@modeler/app/bus';
import * as schedule from './schedule/index.ts';
import * as checklist from './checklist/index.ts';
import * as provenance from './provenance/index.ts';
import * as manuscript from './manuscript/index.ts';
import * as reporting from './reporting/index.ts';
import * as simulation from './simulation/index.ts';
import * as run from './run/index.ts';
import * as inspector from './inspector/index.ts';
import * as palette from './palette/index.ts';
import * as contextPad from './contextPad/index.ts';
import * as layout from './layout/index.ts';
import * as gallery from './gallery/index.ts';
import * as drawio from './drawio/index.ts';
import * as linkml from './linkml/index.ts';

// The views dialog shows their tabs, and the composer its buttons, in this order.
export const FEATURES = [
  schedule, checklist, provenance, manuscript, reporting, simulation, run, inspector, palette, contextPad, layout, gallery, drawio, linkml,
] as const;

type UnionToIntersection<U> =
  (U extends unknown ? (u: U) => void : never) extends (i: infer I) => void ? I : never;

type BusOf<M> = M extends { bus: infer B } ? B : never;

type Handlers = UnionToIntersection<(typeof CORE_BUS)[number] | BusOf<(typeof FEATURES)[number]>>;

type RunKey = Extract<keyof Handlers, `run${string}`>;

/** Every command the bus carries: the core's, and those of every feature's `bus`. */
export type ControllerCommand = { [K in RunKey]: Parameters<Handlers[K]>[1] }[RunKey];

/** What the handler of `C` answers. */
export type CommandResult<C extends ControllerCommand> = {
  [K in RunKey]: C extends Parameters<Handlers[K]>[1] ? Awaited<ReturnType<Handlers[K]>> : never;
}[RunKey];
