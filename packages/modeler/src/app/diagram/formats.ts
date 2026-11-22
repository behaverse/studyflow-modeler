import type { Editor } from '@modeler/app/editor/port';
import type { ExportModel } from '@modeler/app/export/model';
import type { Opener } from '@modeler/app/feature';
import { SKILL_EXPORT_FORMATS, SKILL_OPENERS } from '@modeler/skillModules';
import { DRAWIO_FORMATS } from '@modeler/features/drawio/drawio';
import { LINKML_FORMATS } from '@modeler/features/linkml/linkml';
import { t } from '@modeler/app/i18n';

/** The formats that carry the diagram itself, encoded by `app/export/commands.ts`. */
export type DiagramFormatId = 'studyflow' | 'bpmn' | 'svg' | 'png' | 'tif';

/** A projection names its own id. */
export type ExportFormatId = DiagramFormatId | (string & {});

export type EncodeContext = {
  modeler: Editor;
  renderSvg: () => Promise<{ svg: string; studyflow: string }>;
  /** The diagram as an image that carries it: the study, and the bytes of the images pasted on it. */
  png: () => Promise<Uint8Array>;
  /** The same as a TIFF, at the print size asked for, which it declares. */
  tiff: () => Promise<Uint8Array>;
  /** The diagram as standard BPMN XML, for a projection that carries its source. */
  bpmn: () => Promise<string>;
  /** The semantic view of the diagram, built on demand; only projections read it. */
  exportModel: () => ExportModel;
};

/** `Manuscript` is the figure view's own shelf, not the Save dialog's: see `MANUSCRIPT_FORMATS`. */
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
  /** A projection writes itself: a document derived for another tool, one file per format. */
  encode?: (ctx: EncodeContext) => BlobPart | Promise<BlobPart>;
};


const EXPORT_FORMATS: ExportFormat[] = [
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
    // The figure carries its study, as the `.studyflow.png` in Save does: a reader holding the figure can reopen it.
    encode: async ({ png }) => await png() as BlobPart,
  },
  {
    id: 'figure-tif',
    group: 'Manuscript',
    label: t('TIFF'),
    extension: '.tif',
    mimeType: 'image/tiff',
    embeddable: true,
    // The figure as a journal takes it, at the size on paper the view asks, the study inside as in a `.studyflow.tif`.
    encode: async ({ tiff }) => await tiff() as BlobPart,
  },
  // A projection, a document derived for another tool, carries its descriptor and its encoder: the modeler's own
  // (formats/), then a skill's `modeler.ts`.
  ...DRAWIO_FORMATS,
  ...LINKML_FORMATS,
  ...SKILL_EXPORT_FORMATS,
];

const IMPORTABLE_EXTENSIONS: string[] = EXPORT_FORMATS
  .filter((format) => format.importable)
  .flatMap((format) => [format.extension, ...(format.alsoReads ?? [])]);

/** The foreign formats skills open (a jsPsych timeline): converted to a studyflow on the way in, so the open picker offers them too. */
export const OPENERS: Opener[] = SKILL_OPENERS;

/** Everything "Open" accepts, which is every importable format plus the foreign ones it converts. */
export const OPENABLE_EXTENSIONS: string[] = [...IMPORTABLE_EXTENSIONS, ...OPENERS.map((opener) => opener.extension)];

/** The formats "Open" round-trips, for telling the user what this app will take. */
export const IMPORTABLE_FORMATS: ExportFormat[] = EXPORT_FORMATS.filter((format) => format.importable);

/** Every spelling of one format, longest first, as the open dialog lists them. */
export const extensionsOf = (format: ExportFormat): string[] =>
  [format.extension, ...(format.alsoReads ?? [])];

/** Every compound extension the catalog declares, longest first so the longest match wins. */
export const COMPOUND_EXTENSIONS: string[] = EXPORT_FORMATS
  .flatMap((format) => [format.extension, ...(format.alsoReads ?? [])])
  .filter((extension) => extension.split('.').length > 2)
  .sort((a, b) => b.length - a.length);

/** MIME essence: the file pickers reject a type that carries parameters such as `;charset=utf-8`. */
const mimeEssence = (format: { mimeType: string }): string => format.mimeType.split(';')[0];

/** Every extension the open picker should offer, grouped the way `FilePickerAcceptType` wants it. */
export const OPENABLE_ACCEPT: Record<string, string[]> = EXPORT_FORMATS
  .filter((format) => format.importable)
  .reduce<Record<string, string[]>>((accept, format) => {
    const mime = mimeEssence(format);
    accept[mime] = [...(accept[mime] ?? []), format.extension, ...(format.alsoReads ?? [])];
    return accept;
  }, OPENERS.reduce<Record<string, string[]>>((accept, opener) => {
    const mime = mimeEssence(opener);
    accept[mime] = [...(accept[mime] ?? []), opener.extension];
    return accept;
  }, {}));

/** The skill that opens `filename`, if a foreign format claims its extension. */
export function openerFor(filename: string): Opener | undefined {
  const lower = filename.toLowerCase();
  return OPENERS.find((opener) => lower.endsWith(opener.extension.toLowerCase()));
}

/** Whether the file keeps the images pasted on the canvas: a PNG or a TIFF, in a chunk or a tag of their own. */
export const keepsPastedImages = (format: ExportFormat): boolean => format.mimeType === 'image/png' || format.mimeType === 'image/tiff';

/** Whether the file carries the diagram itself, rather than being a document derived from it. */
export const carriesDiagram = (format: ExportFormat): boolean =>
  !!format.importable || !!format.embeddable;

/**
 * Whether a file in this format is cheap enough to rewrite on every edit. Producing an image means rendering the
 * whole diagram (rasterizing, resolving icons, re-encoding), which takes seconds, so an image is only written by a
 * save the user asked for.
 */
export const autoSavable = (format: ExportFormat): boolean =>
  format.group !== 'Image' && format.group !== 'Manuscript';

/** The save picker offers one format: the one the file is being written back as. */
export function formatAccept(format: ExportFormat): Record<string, string[]> {
  return { [mimeEssence(format)]: [format.extension] };
}

export function importableFormatFor(filename: string): ExportFormat | undefined {
  const lower = filename.toLowerCase();
  return EXPORT_FORMATS
    .filter((format) => format.importable)
    .flatMap((format) => [format.extension, ...(format.alsoReads ?? [])].map((ext) => ({ format, ext })))
    .filter(({ ext }) => lower.endsWith(ext.toLowerCase()))
    .sort((a, b) => b.ext.length - a.ext.length)[0]?.format;
}

/** The shelves the Save dialog offers: a manuscript figure is made in its own view, not saved from here. */
export const EXPORT_FORMAT_GROUPS: Array<[ExportFormatGroup, ExportFormat[]]> = (
  ['Diagram', 'Image', 'Interchange'] as ExportFormatGroup[]
).map((group) => [group, EXPORT_FORMATS.filter((format) => format.group === group)]);

/** The figures the Manuscript view writes: the picture as a paper wants it, carrying the study it shows. */
export const MANUSCRIPT_FORMATS: ExportFormat[] = EXPORT_FORMATS.filter((format) => format.group === 'Manuscript');

export function getExportFormat(id: ExportFormatId): ExportFormat {
  const format = EXPORT_FORMATS.find((candidate) => candidate.id === id);
  if (!format) throw new Error(`Unknown export format: ${id}`);
  return format;
}

export function exportFilename(name: string, format: ExportFormat): string {
  return `${name}${format.extension}`;
}
