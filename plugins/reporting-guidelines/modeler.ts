/** The reporting-guidelines plugin's contribution to the modeler: each document of each guideline it knows, which the
 * views dialog shows in a tab of its own. */
import type { PluginModule } from '@modeler/app/feature';
import { GUIDELINES } from '@plugins/reporting-guidelines/modeler/guidelines';

export default {
  documents: GUIDELINES.flatMap((guideline) => guideline.documents.map((document) => ({
    id: `${guideline.id}-${document.id}`,
    guideline: guideline.name,
    label: document.label,
    description: document.description,
    draw: document.draw,
  }))),
} satisfies PluginModule;
