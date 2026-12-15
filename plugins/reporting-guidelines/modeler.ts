/** Each guideline's documents, each a tab of the views dialog. */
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
