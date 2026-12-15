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

// A feature another needs comes first; the views dialog shows tabs, and the composer buttons, in this order.
export const FEATURES = [
  schedule, checklist, provenance, manuscript, reporting, simulation, run, inspector, palette, contextPad, layout, gallery, drawio, linkml,
] as const;
