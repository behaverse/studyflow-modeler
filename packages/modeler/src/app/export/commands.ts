import { TOOL } from '@modeler/app/version';
import { exportDiagramName } from '@modeler/app/diagram/name';
import { carriesDiagram, exportFilename, getExportFormat, keepsPastedImages, type DiagramFormatId, type EncodeContext, type ExportFormat, type ExportFormatId } from '@modeler/app/diagram/formats';
import { buildExportModel } from '@modeler/app/export/model';
import { dataUrlToBytes, embedPastedImagesIntoPng, embedStudyflowIntoPng } from '@core/document/png';
import { embedPastedImagesIntoTiff, embedStudyflowIntoTiff, encodeTiff, protocolDigest } from '@core/document';
import { notify } from '@modeler/app/noticeStore';
import { DEFAULT_DPI, pixelsAcross, widthOnPaper, type PrintSize } from '@modeler/app/export/printSize';
import { dropUnresolvedIcons, embedBpmnIntoSvg, exportSize, exportToPng, exportToRaster } from '@modeler/app/export/svgEmbedding';
import { stampTrailForExport } from '@modeler/app/provenance/trail';
import { getStoredUserEmail } from '@modeler/app/provenance/user';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';

/** `print` defaults to {@link defaultPrintSize}. */
export type EncodeOptions = { print?: PrintSize };

// The study's XML writes each data association in the standard `ioSpecification` form, so other BPMN tooling sees ordinary BPMN.
function toBpmn(modeler: Editor): Promise<string> {
  return modeler.study.toXml();
}

function toStudyflow(modeler: Editor): string {
  return modeler.study.toYaml();
}

/** Drops the comments after the XML prolog and the icons nothing resolved. */
const cleanedSvg = (svg: string): string => dropUnresolvedIcons(svg.replace(/^(\s*<\?xml[^>]*>\s*)?(?:\s*<!--[\s\S]*?-->\s*)+/i, '$1'));

/** Self-contained, since the renderer inlines each glyph from the stylesheet. */
async function renderSvg(modeler: Editor): Promise<{ svg: string; studyflow: string }> {
  return { svg: cleanedSvg(modeler.toSvg()), studyflow: toStudyflow(modeler) };
}

/** The study and the pasted images ride in PNG chunks; drawn anew on every save, so a pasted image never degrades. */
async function toPng(modeler: Editor): Promise<Uint8Array> {
  const drawn = dataUrlToBytes(await exportToPng(cleanedSvg(modeler.toSvg({ pastedImages: true }))));
  return embedPastedImagesIntoPng(embedStudyflowIntoPng(drawn, modeler.study.toYaml({ pastedImages: true })), modeler.study.pastedImages());
}

/** In the diagram's units, pasted images and padding included. */
export function figureSize(modeler: Editor): { width: number; height: number } {
  return exportSize(cleanedSvg(modeler.toSvg({ pastedImages: true }))) ?? { width: 1, height: 1 };
}

export function defaultPrintSize(modeler: Editor, figure = figureSize(modeler)): PrintSize {
  return modeler.link.printSize ?? { widthMm: widthOnPaper(figure.width), dpi: DEFAULT_DPI };
}

/** LZW, its size on paper in the resolution tags, the study in its XMP packet and the pasted images in a tag of their own. */
async function toTiff(modeler: Editor, print = defaultPrintSize(modeler)): Promise<Uint8Array> {
  const raster = await exportToRaster(cleanedSvg(modeler.toSvg({ pastedImages: true })), pixelsAcross(print.widthMm, print.dpi));
  const { id, name } = modeler.study.root;
  const about = { id, name, digest: await protocolDigest(modeler.study.model), creatorTool: TOOL };
  const drawn = embedStudyflowIntoTiff(encodeTiff(raster, print.dpi), modeler.study.toYaml({ pastedImages: true }), about);
  return embedPastedImagesIntoTiff(drawn, modeler.study.pastedImages());
}

const ENCODERS: Record<DiagramFormatId, (ctx: EncodeContext) => Promise<BlobPart> | BlobPart> = {
  studyflow: ({ modeler }) => toStudyflow(modeler),
  bpmn: ({ modeler }) => toBpmn(modeler),

  // The picture always carries its source: an image that cannot be reopened is a dead end.
  svg: async ({ modeler, renderSvg }) => {
    const { svg } = await renderSvg();
    return embedBpmnIntoSvg(svg, await toBpmn(modeler));
  },

  // The payload lands in its own PNG chunks, at the offset their reader scans; the image is untouched.
  png: async ({ png }) => await png() as BlobPart,
  tif: async ({ tiff }) => await tiff() as BlobPart,
};

/** Here, not in `app/provenance/trail.ts`, because it reads `import.meta` through `TOOL`, which the unit specs loading the trail cannot. */
export function stampProvenance(modeler: Editor, format: ExportFormat): void {
  if (!carriesDiagram(format)) return;
  stampTrailForExport(modeler, {
    who: getStoredUserEmail(),
    tool: TOOL,
  });
}

/** A file of this format holds less than the study: the images pasted on the canvas are not in it. */
export const leavesPastedImagesOut = (modeler: Editor, format: ExportFormat): boolean =>
  modeler.study.pastedImages().size > 0 && !keepsPastedImages(format);

export function sayPastedImagesLeftOut(modeler: Editor, format: ExportFormat): void {
  if (!leavesPastedImagesOut(modeler, format)) return;
  const count = modeler.study.pastedImages().size;
  notify('warning', t('{extension} leaves out the {count} images pasted on the canvas: only a .studyflow.png or a .studyflow.tif keeps them.', { extension: format.extension, count }));
}

export function encodeDiagram(
  modeler: Editor,
  format: ExportFormat,
  options: EncodeOptions = {},
): Promise<BlobPart> | BlobPart {
  const encode = format.encode ?? ENCODERS[format.id as DiagramFormatId];
  if (!encode) throw new Error(`No encoder for export format: ${format.id}`);
  return encode({
    modeler,
    renderSvg: () => renderSvg(modeler),
    png: () => toPng(modeler),
    tiff: () => toTiff(modeler, options.print),
    bpmn: () => toBpmn(modeler),
    exportModel: () => buildExportModel(modeler),
  });
}

/** Resolves to the study's revision the download holds: an edit made while it was drawn is not in it. */
export async function exportDiagram(modeler: Editor, id: ExportFormatId, { filename, print }: EncodeOptions & { filename?: string } = {}): Promise<number> {
  const format = getExportFormat(id);

  stampProvenance(modeler, format);
  sayPastedImagesLeftOut(modeler, format);
  const { revision } = modeler.study;

  const name = filename ?? exportFilename(exportDiagramName(modeler), format);
  const payload = await encodeDiagram(modeler, format, { print });
  saveBlob(new Blob([payload], { type: format.mimeType }), name);
  return revision;
}

export function saveBlob(blob: Blob, filename: string): void {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  // Not revoked at once: some browsers read the URL after `click()` returns.
  setTimeout(() => URL.revokeObjectURL(link.href), 250);
}
