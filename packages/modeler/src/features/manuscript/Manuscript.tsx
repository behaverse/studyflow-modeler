import { useMemo, useState } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { executeCommand } from '@modeler/app/editor/bus';
import { manuscriptFormats } from '@modeler/app/diagram/formats';
import { PrintSizeFields, usePrintSize } from '@modeler/app/export/PrintSizeFields';
import { dropUnresolvedIcons, padSvg } from '@modeler/app/export/svgEmbedding';
import { choice, dialog as d } from '@modeler/app/ui/styles';
import { view as v } from '@modeler/app/views/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** The format that prints at a size on paper, which the view asks while it is the one chosen. */
const SIZED = 'figure-tif';

/**
 * The views' Manuscript tab: the figure the canvas makes, as a paper prints it, the drawing on its own page with a
 * margin round it, and under it the format to write it in and the one Download. Like the images in Save, each figure
 * carries the study it shows, so a reader holding only the figure can open it in the modeler, validate it and run it.
 */
export function ManuscriptView() {
  const modeler = useModeler();
  const formats = manuscriptFormats();
  const [chosen, setChosen] = useState<string | undefined>();
  const format = formats.find(({ id }) => id === chosen) ?? formats[0];
  const [busy, setBusy] = useState(false);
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
    setBusy(true);
    setError(null);
    try {
      await executeCommand(modeler, { type: 'ExportDiagram', format: id, print: size.print });
    } catch (err: any) {
      console.error(err);
      setError(err?.message || t('The figure could not be written.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={v.fill} data-testid="manuscript-view">
      {/* The figure is scaled to fit, not scrolled: the point of the view is seeing the whole page at once. */}
      <div className={`flex-1 min-h-0 flex items-center justify-center ${d.preview}`}>
        <img src={src} alt={t('The diagram as a figure')} className="max-h-full max-w-full object-contain" />
      </div>
      {format && (
        <div className={`${d.footer} flex-wrap`}>
          <div className={choice.track} role="radiogroup" aria-label={t('Format')}>
            {formats.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={id === format.id}
                onClick={() => setChosen(id)}
                data-testid={`manuscript-${id}`}
                className={`${choice.base} ${id === format.id ? choice.selected : choice.idle}`}
              >
                {label}
              </button>
            ))}
          </div>
          {/* The size on paper is the TIFF's alone, so it shows while the TIFF is the format chosen. */}
          {format.id === SIZED && <div className="text-sm text-ink-secondary"><PrintSizeFields size={size} /></div>}
          <button
            type="button"
            disabled={busy || (format.id === SIZED && !size.printable)}
            onClick={() => void write(format.id)}
            data-testid="manuscript-download"
            className={`${d.primaryBtn} ml-auto`}
          >
            <i className={ICONS.download}></i>
            {busy ? t('Working...') : t('Download')}
          </button>
        </div>
      )}
      {error && <p className={`${d.error} mt-2`}>{error}</p>}
    </div>
  );
}
