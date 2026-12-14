import type { Feature, ReportingDocument, View } from '@modeler/app/feature';
import { contributions } from '@modeler/app/features';
import { t } from '@modeler/app/i18n';
import { ICONS } from '@modeler/app/icons';
import { ReportingView } from '@modeler/features/reporting/Reporting';
import { documentViewId } from '@modeler/features/reporting/documents';

/** A guideline's name without its year: `CONSORT`, of `CONSORT 2025`. */
const short = (guideline: string): string => guideline.replace(/\s+\d{4}$/, '');

/** A document's tab: its guideline's short name, and the document's own after it where the guideline asks for several. */
function tabLabel(document: ReportingDocument, all: readonly ReportingDocument[]): string {
  const alone = all.filter((other) => short(other.guideline) === short(document.guideline)).length === 1;
  return alone ? short(document.guideline) : `${short(document.guideline)} ${document.label}`;
}

/** A view for each document the plugins draw, offered while the study's plugins in use draw it. */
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

/**
 * The reporting documents a guideline asks for, drawn from the study by the plugins in use: each is a view of its own,
 * a tab of the views dialog under its guideline's name, found by the guideline's and the document's names.
 */
export const feature: Feature = {
  id: 'reporting',
  description: t('The documents a reporting guideline asks for.'),
  views: [documentViews],
};
