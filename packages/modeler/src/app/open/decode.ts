/** What a file holds of a study: its text, the images pasted on it, and the size on paper a TIFF declares. */
import { looksLikeXml } from '@core/document';
import { extractPastedImagesFromPng, extractStudyflowFromPng } from '@core/document/png';
import { extractStudyflowFromSvg } from '@core/document/svg';
import { extractPastedImagesFromTiff, extractStudyflowFromTiff, tiffResolution, tiffSize } from '@core/document/tiff';
import type { Metamodel } from '@core/model/metamodel';
import { notify } from '@modeler/app/noticeStore';
import { filenameStem } from '@modeler/app/diagram/file';
import { importableFormatFor, openerFor } from '@modeler/app/diagram/formats';
import type { PrintSize } from '@modeler/app/export/printSize';

/** The file as text: what an image carries, else the file itself. */
function fileText(filename: string, content: string | ArrayBuffer): string {
  const format = importableFormatFor(filename);

  if (format?.id === 'png' || format?.id === 'tif') {
    if (typeof content === 'string') throw new Error('PNG and TIFF diagrams must be opened as binary data.');
    return format.id === 'png' ? extractStudyflowFromPng(content) : extractStudyflowFromTiff(content);
  }

  const text = typeof content === 'string' ? content : new TextDecoder().decode(content);
  return format?.id === 'svg' ? extractStudyflowFromSvg(text) : text;
}

/** The study the file holds, as `.studyflow.yaml` or BPMN XML text, to be read with `metamodel`. */
export function studyText(metamodel: Metamodel, filename: string, content: string | ArrayBuffer): string {
  const text = fileText(filename, content);
  if (looksLikeXml(text)) return text;
  // A foreign format a plugin opens (a jsPsych timeline): converted to a studyflow on the way in, same "Open".
  const opener = openerFor(filename);
  if (!opener) return text;
  return opener.toStudyflow(text, {
    name: filenameStem(filename),
    metamodel,
    warn: (message) => notify('warning', message),
  });
}

/** The images pasted on the study, which a PNG or a TIFF keeps beside it. */
export function pastedImagesIn(filename: string, content: string | ArrayBuffer): ReadonlyMap<string, Uint8Array> | undefined {
  const format = importableFormatFor(filename);
  if (typeof content === 'string') return undefined;
  if (format?.id === 'png') return extractPastedImagesFromPng(content);
  if (format?.id === 'tif') return extractPastedImagesFromTiff(content);
  return undefined;
}

/** The size on paper a TIFF declares, its width in pixels over its dots per inch, so a save writes it back at that size. */
export function printSizeOf(filename: string, content: string | ArrayBuffer): PrintSize | undefined {
  if (importableFormatFor(filename)?.id !== 'tif' || typeof content === 'string') return undefined;
  const resolution = tiffResolution(content);
  return resolution && { widthMm: Math.round((tiffSize(content).width / resolution.x) * 254) / 10, dpi: Math.round(resolution.x * 10) / 10 };
}
