import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

import {
  extractPastedImagesFromPng,
  extractPastedImagesFromTiff,
  extractStudyflowFromPng,
  extractStudyflowFromSvg,
  extractStudyflowFromTiff,
  looksLikeXml,
  parseStudy,
  pngResolution,
  pngSize,
  protocolDigest,
  studyToXml,
  tiffResolution,
  tiffSize,
  type StudyflowTiffAbout,
} from '@core/document';
import type { StudyModel } from '@core/model/index';
import type { Metamodel } from '@core/model/metamodel';
import { withoutPastedImages } from '@core/model/pastedImages';
import { studyText } from '@core/model/yaml/text';

export type SourceKind = 'yaml' | 'xml';

export type StudyflowSource = {
  /** YAML, which a `.studyflow.png` or `.studyflow.tif` embeds, or BPMN XML, which a `.studyflow.svg` does. */
  text: string;
  kind: SourceKind;
  container: 'text' | 'png' | 'tif' | 'svg';
  /** By the id each names; only a PNG or a TIFF holds them. */
  pastedImages: ReadonlyMap<string, Uint8Array>;
  /** `resolution` is in dots per inch, when the image says. */
  image?: { width: number; height: number; resolution?: { x: number; y: number } };
};

/** What a run's record names as what ran it (`with`), and a TIFF as what wrote it. */
export const TOOL = `studyflow-cli/${import.meta.env?.APP_VERSION ?? 'dev'}`;

export function containerOf(path: string): StudyflowSource['container'] {
  const extension = extname(path).toLowerCase();
  if (extension === '.png') return 'png';
  if (extension === '.tif' || extension === '.tiff') return 'tif';
  if (extension === '.svg') return 'svg';
  return 'text';
}

export async function readSource(path: string): Promise<StudyflowSource> {
  return sourceOf(await readFile(path), containerOf(path));
}

export function sourceOf(bytes: Uint8Array, container: StudyflowSource['container']): StudyflowSource {
  const text = container === 'png'
    ? extractStudyflowFromPng(bytes)
    : container === 'tif'
      ? extractStudyflowFromTiff(bytes)
      : container === 'svg'
        ? extractStudyflowFromSvg(new TextDecoder().decode(bytes))
        : new TextDecoder().decode(bytes);
  const pastedImages = container === 'png' ? extractPastedImagesFromPng(bytes) : container === 'tif' ? extractPastedImagesFromTiff(bytes) : new Map<string, Uint8Array>();
  const image = container === 'png'
    ? { ...pngSize(bytes), resolution: pngResolution(bytes) }
    : container === 'tif' ? { ...tiffSize(bytes), resolution: tiffResolution(bytes) } : undefined;
  return { text, kind: looksLikeXml(text) ? 'xml' : 'yaml', container, pastedImages, image };
}

/** What a `.studyflow.tif` states about the study it carries, beside the text. */
export async function tiffAbout(model: StudyModel): Promise<StudyflowTiffAbout> {
  const root = model.primaryRoot();
  return { id: root?.id, name: typeof root?.name === 'string' && root.name.trim() ? root.name : undefined, digest: await protocolDigest(model), creatorTool: TOOL };
}

/** XML passes through unread, so only YAML can warn. */
export async function asXml(source: StudyflowSource, metamodel: Metamodel, onWarning?: (message: string) => void): Promise<string> {
  if (source.kind === 'xml') return source.text;
  return studyToXml(withoutPastedImages(await parseStudy(source.text, metamodel, { onWarning })));
}

/** Without the pasted images unless the target keeps them. */
export async function asYaml(source: StudyflowSource, metamodel: Metamodel, onWarning?: (message: string) => void, { pastedImages = false } = {}): Promise<string> {
  const model = await parseStudy(source.text, metamodel, { onWarning });
  const { study } = pastedImages ? model : withoutPastedImages(model);
  return studyText(study, metamodel);
}

export type ParseResult = {
  model: StudyModel;
  warnings: string[];
};

/** XML reads into the YAML reader's form, so a study checks and digests alike in either spelling. `asWritten` keeps
 * its declared data inputs, as a run hands them on. */
export async function parseSource(source: StudyflowSource, metamodel: Metamodel, { asWritten = false } = {}): Promise<ParseResult> {
  const warnings: string[] = [];
  const onWarning = (message: string): void => { warnings.push(message); };
  return { model: await parseStudy(source.text, metamodel, { asWritten, onWarning }), warnings };
}

export async function studySource(model: StudyModel, kind: SourceKind): Promise<string> {
  return kind === 'yaml' ? studyText(model.study, model.metamodel) : studyToXml(model);
}
