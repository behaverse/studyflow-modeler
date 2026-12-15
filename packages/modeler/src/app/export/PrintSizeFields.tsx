import { useMemo, useState } from 'react';
import { defaultPrintSize, figureSize } from '@modeler/app/export/commands';
import { pixelsAcross, type PrintSize } from '@modeler/app/export/printSize';
import { saveDialog as s } from '@modeler/app/export/styles';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';

export type PrintSizeState = {
  /** The figure's size in the diagram's units. */
  figure?: { width: number; height: number };
  /** The fields as typed, strings until read. */
  fields?: { over: PrintSize; widthMm: string; dpi: string };
  print?: PrintSize;
  printable: boolean;
  pixels?: { width: number; height: number };
  setTyped: (fields: { over: PrintSize; widthMm: string; dpi: string }) => void;
};

/** A typed size holds only over the size it replaced, so each opening offers the size afresh. */
export function usePrintSize(modeler: Editor, active: boolean): PrintSizeState {
  const figure = useMemo(() => (active ? figureSize(modeler) : undefined), [active, modeler]);
  const offered = useMemo(() => (figure ? defaultPrintSize(modeler, figure) : undefined), [figure, modeler]);
  const [typed, setTyped] = useState<PrintSizeState['fields']>();
  const fields = typed?.over === offered ? typed : offered && { over: offered, widthMm: String(offered.widthMm), dpi: String(offered.dpi) };
  const print = fields && { widthMm: Number(fields.widthMm), dpi: Number(fields.dpi) };
  const printable = !print || (print.widthMm > 0 && print.dpi > 0);
  const pixels = figure && print && printable
    ? { width: pixelsAcross(print.widthMm, print.dpi), height: Math.max(1, Math.round((pixelsAcross(print.widthMm, print.dpi) * figure.height) / figure.width)) }
    : undefined;
  return { figure, fields, print, printable, pixels, setTyped };
}

export function PrintSizeFields({ size }: { size: PrintSizeState }) {
  const { figure, fields, pixels, setTyped } = size;
  if (!fields) return null;
  return (
    <div className={s.inline}>
      <input
        id="export-print-width"
        type="number"
        min="1"
        step="0.1"
        inputMode="decimal"
        aria-label={t('Width in mm')}
        data-testid="export-print-width"
        data-units={figure?.width}
        value={fields.widthMm}
        onChange={(e) => setTyped({ ...fields, widthMm: e.target.value })}
        className={s.numberField}
      />
      <span>{t('mm wide, at')}</span>
      <input
        type="number"
        min="1"
        step="1"
        inputMode="numeric"
        aria-label={t('Dots per inch')}
        data-testid="export-print-dpi"
        value={fields.dpi}
        onChange={(e) => setTyped({ ...fields, dpi: e.target.value })}
        className={s.numberField}
      />
      <span>{t('dpi')}</span>
      {pixels && <span className="text-ink-muted" data-testid="export-print-pixels">{t('{width} × {height} px', { width: pixels.width, height: pixels.height })}</span>}
    </div>
  );
}
