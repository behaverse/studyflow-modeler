import type { ReportingDocument } from '@modeler/app/feature';

export const documentViewId = (document: Pick<ReportingDocument, 'id'>): string => `reporting-${document.id}`;
