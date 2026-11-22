import { useMemo, useState } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { executeCommand } from '@modeler/app/editor/bus';
import { MANUSCRIPT_FORMATS } from '@modeler/app/diagram/formats';
import { PrintSizeFields, usePrintSize } from '@modeler/app/export/PrintSizeFields';
import { dropUnresolvedIcons, padSvg } from '@modeler/app/export/svgEmbedding';
import { dialog as d } from '@modeler/app/ui/styles';
import { view as v } from '@modeler/app/views/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/**
 * The views' Manuscript tab: the figure the canvas makes, as a paper prints it, the drawing on its own page with a
 * margin round it. Like the images in Save, each figure carries the study it shows, so a reader holding only the
 * figure can open it in the modeler, validate it and run it.
 */
export function ManuscriptView() {
  const modeler = useModeler();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The TIFF prints at a size the view asks; the other figures are a pixel a unit, or vectors.
  const size = usePrintSize(modeler, true);

  // An `<img>`, not inlined markup: the figure carries its own ids, and this keeps them out of the page.
  // A data URL rather than an object URL: nothing to revoke, so nothing to get the lifetime wrong.
  const src = useMemo(
    () => `data:image/svg+xml;utf8,${encodeURIComponent(padSvg(dropUnresolvedIcons(modeler.toSvg({ pastedImages: true }))))}`,
    [modeler],
  );

  async function write(id: string) {
    setBusy(id);
    setError(null);
    try {
      await executeCommand(modeler, { type: 'ExportDiagram', format: id, print: size.print });
    } catch (err: any) {
      console.error(err);
      setError(err?.message || t('The figure could not be written.'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={v.fill} data-testid="manuscript-view">
      {/* The figure is scaled to fit, not scrolled: the point of the view is seeing the whole page at once. */}
      <div className={`flex-1 min-h-0 flex items-center justify-center ${d.preview}`}>
        <img src={src} alt={t('The diagram as a figure')} className="max-h-full max-w-full object-contain" />
      </div>
      <div className={`${d.footer} flex-wrap justify-between`}>
        <div className="flex items-center gap-2 text-sm text-ink-secondary">
          <label htmlFor="export-print-width" className="font-medium shrink-0">{t('TIFF')}</label>
          <PrintSizeFields size={size} />
        </div>
        <div className="flex items-center gap-2">
          {MANUSCRIPT_FORMATS.map((format) => (
            <button
              key={format.id}
              type="button"
              disabled={busy !== null || (format.id === 'figure-tif' && !size.printable)}
              onClick={() => void write(format.id)}
              data-testid={`manuscript-${format.id}`}
              // Four equal ways out, none the default: each a secondary button.
              className={d.secondaryBtn}
            >
              <i className={ICONS.download}></i>
              {busy === format.id ? t('Working...') : format.label}
            </button>
          ))}
        </div>
      </div>
      {error && <p className={`${d.error} mt-2`}>{error}</p>}
    </div>
  );
}
