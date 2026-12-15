import type { Feature, ReportingDocument, View } from '@modeler/app/feature';
import { contributions } from '@modeler/app/features';
import { t } from '@modeler/app/i18n';
import { ICONS } from '@modeler/app/icons';
import { ReportingView } from '@modeler/features/reporting/Reporting';
import { documentViewId } from '@modeler/features/reporting/documents';

/** A guideline's name without its year: `CONSORT`, of `CONSORT 2025`. */
const short = (guideline: string): string => guideline.replace(/\s+\d{4}$/, '');

/** The guideline's short name, with the document's after it where the guideline asks for several. */
function tabLabel(document: ReportingDocument, all: readonly ReportingDocument[]): string {
  const alone = all.filter((other) => short(other.guideline) === short(document.guideline)).length === 1;
  return alone ? short(document.guideline) : `${short(document.guideline)} ${document.label}`;
}

/** Each offered while a plugin the study uses draws its document. */
function documentViews(): View[] {
  const documents = contributions('documents');
  return documents.map((document) => ({
    id: documentViewId(document),
    label: tabLabel(document, documents),
    icon: ICONS.reporting,
    keywords: `reporting guideline diagram ${document.guideline} ${document.label}`,
    when: (context) => context.documents.some(({ id }) => id === document.id),
    View: ReportingView,
  }));
}

/** Each document a guideline asks for, drawn by the plugin that knows the guideline, is a view of its own. */
export const feature: Feature = {
  id: 'reporting',
  description: t('Reporting documents'),
  views: [documentViews],
};
