import type { Editor } from '@modeler/app/editor/port';
import type { ExportModel } from '@modeler/app/export/model';
import type { Opener } from '@modeler/app/feature';
import { contributions } from '@modeler/app/features';
import { t } from '@modeler/app/i18n';

/** Encoded by `app/export/commands.ts`. */
export type DiagramFormatId = 'studyflow' | 'bpmn' | 'svg' | 'png' | 'tif';

/** A projection names its own id. */
export type ExportFormatId = DiagramFormatId | (string & {});

export type EncodeContext = {
  modeler: Editor;
  renderSvg: () => Promise<{ svg: string; studyflow: string }>;
  /** Carries the study and the pasted images' bytes. */
  png: () => Promise<Uint8Array>;
  /** At the print size asked for, which it declares. */
  tiff: () => Promise<Uint8Array>;
  /** Standard BPMN XML, for a projection that carries its source. */
  bpmn: () => Promise<string>;
  /** Built on demand; only projections read it. */
  exportModel: () => ExportModel;
};

/** `Manuscript` is the figure view's own shelf (`manuscriptFormats`), not the Save dialog's. */
export type ExportFormatGroup = 'Diagram' | 'Image' | 'Interchange' | 'Manuscript';

export type ExportFormat = {
  id: ExportFormatId;
  group: ExportFormatGroup;
  label: string;
  extension: string;
  mimeType: string;
  /** Carries the studyflow inside it, so the exported picture opens back in this modeler. */
  embeddable?: boolean;
  importable?: boolean;
  alsoReads?: string[];
  /** A projection writes itself: a document derived for another tool. */
  encode?: (ctx: EncodeContext) => BlobPart | Promise<BlobPart>;
};


const CORE_FORMATS: ExportFormat[] = [
  {
    id: 'studyflow',
    group: 'Diagram',
    label: t('Studyflow'),
    // `.studyflow.*`: the part before the last dot says what the file is, the part after how it is encoded.
    extension: '.studyflow.yaml',
    mimeType: 'text/yaml;charset=utf-8',
    importable: true,
    alsoReads: ['.studyflow'],
  },
  {
    id: 'bpmn',
    group: 'Diagram',
    label: t('BPMN 2.0 XML'),
    extension: '.bpmn',
    mimeType: 'application/xml;charset=utf-8',
    importable: true,
    alsoReads: ['.xml'],
  },
  {
    id: 'svg',
    group: 'Image',
    label: t('SVG'),
    extension: '.studyflow.svg',
    mimeType: 'image/svg+xml;charset=utf-8',
    embeddable: true,
    importable: true,
    alsoReads: ['.svg'],
  },
  {
    id: 'png',
    group: 'Image',
    label: t('PNG'),
    extension: '.studyflow.png',
    mimeType: 'image/png',
    embeddable: true,
    importable: true,
    alsoReads: ['.png'],
  },
  {
    id: 'tif',
    group: 'Image',
    label: t('TIFF'),
    extension: '.studyflow.tif',
    mimeType: 'image/tiff',
    embeddable: true,
    importable: true,
    alsoReads: ['.studyflow.tiff', '.tif', '.tiff'],
  },
  {
    id: 'figure-png',
    group: 'Manuscript',
    label: t('PNG'),
    extension: '.png',
    mimeType: 'image/png',
    embeddable: true,
    // Carries its study, as the `.studyflow.png` does, so a reader holding the figure can reopen it.
    encode: async ({ png }) => await png() as BlobPart,
  },
  {
    id: 'figure-tif',
    group: 'Manuscript',
    label: t('TIFF'),
    extension: '.tif',
    mimeType: 'image/tiff',
    embeddable: true,
    // At the size on paper the view asks, the study inside as in a `.studyflow.tif`.
    encode: async ({ tiff }) => await tiff() as BlobPart,
  },
];

export function exportFormats(): ExportFormat[] {
  return [...CORE_FORMATS, ...contributions('exports')];
}

export function openers(): Opener[] {
  return contributions('opens');
}

export function importableFormats(): ExportFormat[] {
  return exportFormats().filter((format) => format.importable);
}

/** Its own extension first, as the open dialog lists them. */
export const extensionsOf = (format: ExportFormat): string[] =>
  [format.extension, ...(format.alsoReads ?? [])];

export function openableExtensions(): string[] {
  return [...importableFormats().flatMap(extensionsOf), ...openers().map((opener) => opener.extension)];
}

/** Longest first, so the longest match wins. */
export function compoundExtensions(): string[] {
  return exportFormats()
    .flatMap(extensionsOf)
    .filter((extension) => extension.split('.').length > 2)
    .sort((a, b) => b.length - a.length);
}

/** MIME essence: the file pickers reject a type that carries parameters such as `;charset=utf-8`. */
const mimeEssence = (format: { mimeType: string }): string => format.mimeType.split(';')[0];

export function openableAccept(): Record<string, string[]> {
  return importableFormats().reduce<Record<string, string[]>>((accept, format) => {
    const mime = mimeEssence(format);
    accept[mime] = [...(accept[mime] ?? []), ...extensionsOf(format)];
    return accept;
  }, openers().reduce<Record<string, string[]>>((accept, opener) => {
    const mime = mimeEssence(opener);
    accept[mime] = [...(accept[mime] ?? []), opener.extension];
    return accept;
  }, {}));
}

export function openerFor(filename: string): Opener | undefined {
  const lower = filename.toLowerCase();
  return openers().find((opener) => lower.endsWith(opener.extension.toLowerCase()));
}

/** PNG and TIFF keep pasted images in a chunk or a tag of their own. */
export const keepsPastedImages = (format: ExportFormat): boolean => format.mimeType === 'image/png' || format.mimeType === 'image/tiff';

export const carriesDiagram = (format: ExportFormat): boolean =>
  !!format.importable || !!format.embeddable;

/** An image takes seconds to render, so only a save the user asks for writes one. */
export const autoSavable = (format: ExportFormat): boolean =>
  format.group !== 'Image' && format.group !== 'Manuscript';

/** One format: the one the file is being written back as. */
export function formatAccept(format: ExportFormat): Record<string, string[]> {
  return { [mimeEssence(format)]: [format.extension] };
}

export function importableFormatFor(filename: string): ExportFormat | undefined {
  const lower = filename.toLowerCase();
  return importableFormats()
    .flatMap((format) => extensionsOf(format).map((ext) => ({ format, ext })))
    .filter(({ ext }) => lower.endsWith(ext.toLowerCase()))
    .sort((a, b) => b.ext.length - a.ext.length)[0]?.format;
}

/** A manuscript figure is made in its own view, not saved from here. */
export function exportFormatGroups(): Array<[ExportFormatGroup, ExportFormat[]]> {
  const formats = exportFormats();
  return (['Diagram', 'Image', 'Interchange'] as ExportFormatGroup[]).map((group) => [group, formats.filter((format) => format.group === group)]);
}

export function manuscriptFormats(): ExportFormat[] {
  return exportFormats().filter((format) => format.group === 'Manuscript');
}

export function getExportFormat(id: ExportFormatId): ExportFormat {
  const format = exportFormats().find((candidate) => candidate.id === id);
  if (!format) throw new Error(`Unknown export format: ${id}`);
  return format;
}

export function exportFilename(name: string, format: ExportFormat): string {
  return `${name}${format.extension}`;
}
