import { useMemo, useState } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { exportDiagram } from '@modeler/app/export/commands';
import { manuscriptFormats } from '@modeler/app/diagram/formats';
import { PrintSizeFields, usePrintSize } from '@modeler/app/export/PrintSizeFields';
import { dropUnresolvedIcons, padSvg } from '@modeler/app/export/svgEmbedding';
import { Choices } from '@modeler/app/ui/Choices';
import { dialog as d } from '@modeler/app/ui/styles';
import { view as v } from '@modeler/app/views/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** The one format with a size on paper, asked while it is chosen. */
const SIZED = 'figure-tif';

/** Like Save's images, each figure carries the study it shows, so a reader with only the figure can open, validate and run it. */
export function ManuscriptView() {
  const modeler = useModeler();
  const formats = manuscriptFormats();
  const [chosen, setChosen] = useState<string | undefined>();
  const format = formats.find(({ id }) => id === chosen) ?? formats[0];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The TIFF prints at a size the view asks; the other figures are a pixel a unit, or vectors.
  const size = usePrintSize(modeler, true);

  // An `<img>` keeps the figure's own ids out of the page; a data URL needs no revoking.
  const src = useMemo(
    () => `data:image/svg+xml;utf8,${encodeURIComponent(padSvg(dropUnresolvedIcons(modeler.toSvg({ pastedImages: true }))))}`,
    [modeler],
  );

  async function write(id: string) {
    setBusy(true);
    setError(null);
    try {
      await exportDiagram(modeler, id, { print: size.print });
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
          <Choices
            role="radios"
            label={t('Format')}
            options={formats.map(({ id, label }) => ({ id, label, testId: `manuscript-${id}` }))}
            value={format.id}
            onPick={setChosen}
          />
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
