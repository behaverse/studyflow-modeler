import type { ReportingDocument } from '@modeler/app/feature';

/** The id of the view that shows `document`, among the views of every feature. */
export const documentViewId = (document: Pick<ReportingDocument, 'id'>): string => `reporting-${document.id}`;
