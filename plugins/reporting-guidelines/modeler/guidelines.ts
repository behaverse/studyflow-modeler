import type { Guideline } from '@plugins/reporting-guidelines/modeler/guideline';
import { consort } from '@plugins/reporting-guidelines/modeler/consort';
import { spirit } from '@plugins/reporting-guidelines/modeler/spirit';

/** In the order the modeler lists them; SKILL.md, "Adding a guideline", says how to add one. */
export const GUIDELINES: Guideline[] = [consort, spirit];
