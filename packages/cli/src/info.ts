import { BPMN } from '@core/constants';
import { protocolDigest } from '@core/document';
import { documentationOf, isElement, type Element, type Value } from '@core/model/index';
import type { Metamodel } from '@core/model/metamodel';
import { parseSource, readSource, type StudyflowSource } from '@cli/studyfile';

export type StudyInfo = {
  file: {
    container: StudyflowSource['container'];
    kind: StudyflowSource['kind'];
    /** A raster image's size in pixels and, when it declares a resolution, in millimetres on paper. */
    image?: { width: number; height: number; dpi?: number; widthMm?: number; heightMm?: number };
  };
  study: { id?: string; name?: string; version?: string; documentation?: string };
  /** The protocol digest a run records as its `plan` (`sha256:…`). */
  protocol: string;
  /** The protocol digest without who answers each actor pool: the same for copies that differ only in their actor. */
  protocolForAnyActor: string;
  /** Flow element counts by the BPMN element each is, subprocesses' included. */
  elements: Record<string, number>;
  warnings: string[];
};

const text = (value: Value | undefined): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

export async function info(input: string, metamodel: Metamodel): Promise<StudyInfo> {
  const source = await readSource(input);
  const { model, warnings } = await parseSource(source, metamodel);

  const root = model.primaryRoot();
  const elements: Record<string, number> = {};
  const count = (container: Element | undefined): void => {
    for (const element of Array.isArray(container?.flowElements) ? container.flowElements.filter(isElement) : []) {
      const type = model.host(element);
      elements[type] = (elements[type] ?? 0) + 1;
      if (element.flowElements) count(element);
    }
  };
  // Every pool's process, or the one process a study of one pool is.
  const processes = model.study.roots.filter((element) => model.host(element) === BPMN.Process);
  for (const process of processes.length > 0 ? processes : [root]) count(process);

  const { image } = source;
  // On paper to a hundredth of a millimetre, as far as a print size is set.
  const mm = (pixels: number, dots: number) => Math.round((pixels / dots) * 2540) / 100;
  const printed = image?.resolution && { dpi: image.resolution.x, widthMm: mm(image.width, image.resolution.x), heightMm: mm(image.height, image.resolution.y) };
  return {
    file: { container: source.container, kind: source.kind, ...(image && { image: { width: image.width, height: image.height, ...printed } }) },
    study: {
      id: root?.id,
      name: text(root?.name),
      version: text(model.studyOf(root)?.version),
      documentation: documentationOf(root),
    },
    protocol: await protocolDigest(model),
    protocolForAnyActor: await protocolDigest(model, { anyActor: true }),
    elements,
    warnings,
  };
}
