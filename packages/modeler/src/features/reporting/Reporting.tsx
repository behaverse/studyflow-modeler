import { useMemo } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { exportDiagramName } from '@modeler/app/diagram/name';
import { saveBlob } from '@modeler/app/export/commands';
import type { ReportingDocument } from '@modeler/app/feature';
import { reportingDocuments } from '@modeler/app/documents';
import { dialog as d } from '@modeler/app/ui/styles';
import { view as v } from '@modeler/app/views/styles';
import { ICONS } from '@modeler/app/icons';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';
import { documentViewId } from '@modeler/features/reporting/documents';

/** The document's drawing of the study, or the reason it has none. A plugin's error is reported here instead of thrown at the app. */
function drawn(modeler: Editor, document: ReportingDocument): { svg: string } | { unavailable: string } {
  try {
    return document.draw(modeler);
  } catch (err) {
    console.error(`Reporting document ${document.id} could not be drawn:`, err);
    return { unavailable: t('This document could not be drawn: {reason}', { reason: err instanceof Error ? err.message : String(err) }) };
  }
}

/**
 * A reporting document's tab of the views dialog: the document a guideline asks of a study, drawn from the diagram as
 * it stands by the plugin that knows the guideline, under its full name. One component draws every document, so it is
 * told which view it is; it reads the study and writes nothing to it.
 */
export function ReportingView({ id }: { id: string }) {
  const modeler = useModeler();
  const { catalog } = modeler.study.model.metamodel;
  const document = useMemo(() => reportingDocuments(catalog).find((candidate) => documentViewId(candidate) === id), [catalog, id]);
  const figure = useMemo(() => (document ? drawn(modeler, document) : undefined), [document, modeler]);
  if (!document || !figure) return null;
  // An `<img>`, as the Manuscript view shows its figure: the picture keeps its own ids out of the page.
  const src = 'svg' in figure ? `data:image/svg+xml;utf8,${encodeURIComponent(figure.svg)}` : undefined;

  return (
    <div className={v.fill} data-testid="reporting-view">
      <h3 className={v.heading} title={document.description}>{document.guideline} · {document.label}</h3>
      <div className={`flex-1 min-h-0 overflow-auto flex items-start justify-center ${d.preview}`}>
        {src
          ? <img src={src} alt={`${document.guideline}: ${document.label}`} data-testid="reporting-figure" className="max-w-full" />
          : <p className={`${d.empty} self-center`} data-testid="reporting-unavailable">{'unavailable' in figure ? figure.unavailable : ''}</p>}
      </div>
      <div className={`${d.footer} justify-end`}>
        <button
          type="button"
          disabled={!('svg' in figure)}
          data-testid="reporting-download"
          onClick={() => {
            if ('svg' in figure) saveBlob(new Blob([figure.svg], { type: 'image/svg+xml;charset=utf-8' }), `${exportDiagramName(modeler)}.${document.id}.svg`);
          }}
          className={d.primaryBtn}
        >
          <i className={ICONS.download}></i>
          {t('SVG')}</button>
      </div>
    </div>
  );
}
