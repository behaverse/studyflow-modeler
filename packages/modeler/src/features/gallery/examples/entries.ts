import { StudyModel } from '@core/model/index';
import type { Metamodel } from '@core/model/metamodel';
import { readStudy } from '@core/model/yaml';
import { compareExamples } from '@modeler/features/gallery/examples/catalog';
import { exampleMetadata } from '@modeler/features/gallery/examples/metadata';
import { drawPreview } from '@modeler/features/gallery/examples/preview';
import { filenameStem } from '@modeler/app/diagram/file';
import { activeFeatures } from '@modeler/app/features';
import { t } from '@modeler/app/i18n';

/**
 * An example ships with a plugin, as a `.studyflow.yaml` in its `examples/` folder, and that plugin is
 * its gallery shelf. Its card is drawn when the gallery first opens.
 */
const exampleFiles = import.meta.glob(
  '@plugins/*/examples/*.studyflow.yaml',
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;

export type ExampleEntry = {
  filename: string;
  url: string;
  /** The card's picture, once drawn. */
  thumb?: string;
  title: string;
  summary: string;
  /** Gallery shelf: the plugin whose `examples/` folder holds the file. */
  category: string;
  /** Its plugin features it (`featured` in the plugin's `modeler.ts`): the New Study dialog leads with it. */
  featured: boolean;
  error?: string;
};

/**
 * The cards read with each metamodel, kept for the page: the gallery remounts on every open, and a card is drawn with
 * the schemas the study is read with, so a plugin turned on, which reads the study with another metamodel, draws them again.
 */
type Read = { reading: Promise<ExampleEntry[]>; cards?: ExampleEntry[] };
const READ = new WeakMap<Metamodel, Read>();

/** The cards as read with `metamodel`, else the filenames alone: enough to draw the gallery before any file has been read. */
export function buildInitialEntries(metamodel: Metamodel): ExampleEntry[] {
  return READ.get(metamodel)?.cards ?? named();
}

/** The examples the features that are on lead the New Study dialog with, each as `<plugin>/<example>` (`featured`). */
function featuredExamples(): ReadonlySet<string> {
  return new Set(activeFeatures().flatMap(({ feature }) => (feature.featured ?? []).map((example) => `${feature.id}/${example}`)));
}

/** Every example by its file's name, before it is read. */
function named(): ExampleEntry[] {
  const featured = featuredExamples();
  return Object.entries(exampleFiles)
    .map(([path, url]): ExampleEntry => {
      const filename = path.split('/').pop() ?? path;
      const category = path.split('/').at(-3) ?? '';
      return { filename, url, title: filenameStem(filename), summary: '', category, featured: featured.has(`${category}/${filenameStem(filename)}`) };
    })
    // In the order the read cards take, as near as file names tell it, so the cards the dialog leads with stay put.
    .sort(compareExamples);
}

/**
 * The same entries with each example's title and blurb read in, and each example drawn. A
 * failed read keeps the card and marks it; an example this page's schemas cannot build is left out.
 */
export function loadExampleEntries(metamodel: Metamodel): Promise<ExampleEntry[]> {
  const known = READ.get(metamodel);
  if (known) return known.reading;
  const read: Read = {
    reading: Promise.all(
      named().map(async (entry) => {
        try {
          return card(entry, await fetch(entry.url).then((r) => r.text()), metamodel);
        } catch (err) {
          console.error(`Failed to read example ${entry.filename}:`, err);
          return { ...entry, error: t('Could not be read. Reload the page to try again.') };
        }
      }),
    ).then((entries) => (read.cards = entries.filter((entry) => entry !== undefined).sort(compareExamples))),
  };
  READ.set(metamodel, read);
  return read.reading;
}

/** An example's card, drawn; nothing when it names a type no enabled schema declares. */
function card(entry: ExampleEntry, yaml: string, metamodel: Metamodel): ExampleEntry | undefined {
  let model;
  try {
    model = new StudyModel(readStudy(yaml, metamodel, () => {}), metamodel);
  } catch (err) {
    console.warn(`Example ${entry.filename} is left out of the gallery:`, err);
    return undefined;
  }
  const metadata = exampleMetadata(model, entry.title);
  const svg = drawPreview(model, document);
  return { ...entry, ...metadata, thumb: URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) };
}
