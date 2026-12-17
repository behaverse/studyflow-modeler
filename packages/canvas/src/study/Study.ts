import { BPMN } from '@core/constants.ts';
import { parseStudy, studyToXml } from '@core/document/index.ts';
import { categoryOf, isDataShape, isExpandable } from '@core/document/outline.ts';
import { isPastedImage, pastedImageAttributes, pastedImageId, pastedImageIds, withoutPastedImages } from '@core/model/pastedImages.ts';
import { dataUrlToBytes, isPng, pngSize, pngToDataUrl } from '@core/document/png.ts';
import { eventDefinitionTypeOf } from '@core/element/index.ts';
import { MACHINE } from '@core/engine/machine.ts';
import { isElement, StudyModel, type Element, type Value } from '@core/model/index.ts';
import { participantKinds, setBandsIn, type BandChange } from '@core/model/choreography.ts';
import { setItemSubjectIn, setMessageItemIn, type Ids } from '@core/model/items.ts';
import type { Metamodel } from '@core/model/metamodel.ts';
import { attributeOf, patchDoc } from '@core/model/patch.ts';
import type { YamlDoc } from '@core/model/yaml/read.ts';
import { writeStudy } from '@core/model/yaml/write.ts';
import { readStudy, studyText } from '@core/model/yaml/text.ts';
import { toLocalName } from '@core/naming.ts';
import { partsOf } from '@core/notation/composed.ts';
import { namedActors, settleActors } from '@canvas/study/actors.ts';
import { attributesOf, type AttributeRecord } from '@canvas/study/attributes.ts';
import { APPEND_DISTANCE, appendSpot, freeSpot } from '@canvas/study/autoplace.ts';
import { declares, describeType, extensionMisfit, NOTHING, refused, runRead, runStep, shapeFor } from '@canvas/study/calls.ts';
import { installedCatalog, type Catalog } from '@canvas/study/catalog.ts';
import { tasksReferencing } from '@canvas/study/choreography.ts';
import { writeLayout } from '@canvas/study/di.ts';
import { sceneOf } from '@canvas/study/draft.ts';
import { moveBy, type Movable } from '@canvas/study/drag.ts';
import { idsIn, listOf } from '@canvas/study/elements.ts';
import { containerOf, hitTest, obstaclesIn } from '@canvas/study/hit.ts';
import { History } from '@canvas/study/history.ts';
import type { ImportOptions } from '@canvas/study/import.ts';
import { Mutator, type AddShapeSpec, type Commit } from '@canvas/study/mutator.ts';
import { autoLayout, type LayoutFormat } from '@canvas/study/layout/index.ts';
import { rerouteEdges, routableEnd, routeFor } from '@canvas/study/orthogonal.ts';
import { defaultSizeFor, prototypeOf, shapeSpec, type CreatePrototype, type NewElement, type NewShape } from '@canvas/study/prototype.ts';
import { openForDrop, Rules, type RuleElement } from '@canvas/study/rules.ts';
import { flowMiddle } from '@canvas/study/text.ts';
import type { Bounds, Drawable, ElementColors, FontPatch, Point, Scene, SceneEdge, SceneElement, SceneNode } from '@canvas/study/scene.ts';
import { recordOf, type ElementRecord } from '@canvas/study/records.ts';
import { buildTemplate, findTemplate, layOutTemplate } from '@canvas/study/templates.ts';
import { storeNameRefused, storeOf } from '@canvas/study/stores.ts';
import { idsOf, revisedIds, sceneIds, textsOf, versionIds } from '@canvas/study/changes.ts';
import { copyOf, fragmentOf } from '@canvas/study/clipboard.ts';
import { ASKABLE_TOOLS, isStepTool, misfitOf, STUDY_TOOLS, type StepTool, type StudyTool, type ToolResult } from '@canvas/study/tools.ts';
import { attachedTo, boundsOf, edgesAffectedBy, hostOf, isDescendantOf, planeOf } from '@canvas/study/tree.ts';

/** `changed` holds the root's id when the diagram's own properties changed. */
export interface ChangedIds {
  readonly added: readonly string[];
  readonly changed: readonly string[];
  readonly removed: readonly string[];
}

/** An 'edit' is one commit; a 'load', 'undo' or 'redo' swaps the document, so every id both hold, the root's too, is changed. */
export interface StudyChange extends ChangedIds {
  readonly cause: 'edit' | 'load' | 'undo' | 'redo';
}

export type BandsChange = { top?: BandChange; bottom?: BandChange; initiator?: 'top' | 'bottom'; kinds?: { top?: string; bottom?: string } };

export interface OpenOptions extends ImportOptions {
  metamodel: Metamodel;
}

/** One verb's outcome, read alike by a host and an AI: when `ok` is false, `reason` says why nothing was written. */
export interface StudyResult extends ChangedIds {
  readonly ok: boolean;
  readonly reason?: string;
  /** The element the verb made, when it made one. */
  readonly id?: string;
}

/** Whether a verb would run, and why not; `can` returns it. */
export interface Verdict {
  readonly ok: boolean;
  readonly reason?: string;
}

type ChangeListener = (change: StudyChange) => void;

/** For the canvas's views, which write only through the verbs and `settle` (ESLint holds them to it). */
export interface StudyInternals {
  readonly scene: Scene;
  /** Shared by the verbs and every view's gestures, so both refuse alike. */
  readonly rules: Rules;
  /** Commit as one edit what a gesture already moved in the scene, and the container its drop changes. */
  settle(changed: readonly SceneElement[], rehome?: { nodes: readonly SceneNode[]; into?: SceneNode }): StudyResult;
  /** Edits under one key, each within `RUN_WINDOW_MS` of the last, are one undo step (a run of arrow-key nudges). */
  runAs(key: string, edit: () => void): void;
}

/** A paste with no place lands this far right and down of where its document draws it, beside what it copied. */
const PASTE_STEP = 20;

/** `drafted`: the ids a draft placed that no edit has touched yet. */
interface Own extends StudyInternals {
  readonly mutator: Mutator;
  readonly drafted: Set<string>;
}

const internals = new WeakMap<Study, Own>();

/** For the canvas's views and gestures; the package index does not export it. */
export function studyInternals(study: Study): StudyInternals {
  return internals.get(study)!;
}

/** The mutator behind `study`: for `study/` and its specs, never a view (ESLint holds the views to the verbs). */
export function studyMutator(study: Study): Mutator {
  return internals.get(study)!.mutator;
}

function own(study: Study): Own {
  return internals.get(study)!;
}

/** The `.studyflow.yaml` tree as JSON, not YAML text: the same content, written and read back several times faster. */
function snapshotOf(model: StudyModel): string {
  return JSON.stringify(writeStudy(model.study, model.metamodel));
}

/** The longest side a pasted image takes, in the drawing's units: a screenshot comes in smaller than the diagram. */
const PASTED_IMAGE_SIDE = 640;

function modelOfSnapshot(snapshot: string, metamodel: Metamodel, onWarning: (message: string) => void = () => {}): StudyModel {
  return new StudyModel(readStudy(JSON.parse(snapshot) as YamlDoc, metamodel, onWarning), metamodel);
}

export class Study {
  /** The tools an AI drives a study with, in the shape MCP lists them. */
  static readonly tools: readonly StudyTool[] = STUDY_TOOLS;

  private readonly listeners = new Set<ChangeListener>();
  /** Changes held back while a batch runs (`atomic`). */
  private holding: StudyChange[] | undefined;
  private readonly options: ImportOptions;
  private readonly rules = new Rules(() => this.model.metamodel.catalog);
  /** A snapshot ({@link snapshotOf}) after each edit; undo and redo step through them. */
  private readonly history: History<string>;
  /** The last commit, for the verb that made it to report. */
  private committed?: Commit;
  /** Pasted images as data URLs, beside the document so no undo step holds one; an undone paste's image stays for a redo. */
  private readonly imageUrls = new Map<string, string>();

  private constructor(model: StudyModel, options: ImportOptions) {
    this.options = options;
    this.read(model, 0);
    // As read: a drawing drafted for an undrawn study is part of it from the start.
    this.history = new History(snapshotOf(model), options.clock ?? MACHINE.clock);
  }

  /** `text` is a `.studyflow.yaml` or BPMN XML file. */
  static async open(text: string, options: OpenOptions): Promise<Study> {
    return new Study(await parseStudy(text, options.metamodel, options), options);
  }

  /** Edits `model` in place from here on. */
  static of(model: StudyModel, options: ImportOptions = {}): Study {
    return new Study(model, options);
  }

  /** A 'load', which starts the history over; `pastedImages` are the bytes a `.studyflow.png` keeps beside its text. */
  async load(source: string | StudyModel, pastedImages: ReadonlyMap<string, Uint8Array> = new Map()): Promise<void> {
    const model = typeof source === 'string' ? await parseStudy(source, this.model.metamodel, this.options) : source;
    this.imageUrls.clear();
    for (const [id, png] of pastedImages) this.imageUrls.set(id, pngToDataUrl(png));
    this.swap(model, 'load');
  }

  /** Take `source` as the next version, one undo step where `load` starts over: how another tool's write to the file arrives. */
  async adopt(source: string | StudyModel): Promise<StudyResult> {
    const model = typeof source === 'string' ? await parseStudy(source, this.model.metamodel, this.options) : source;
    const ids = versionIds(this.model, model);
    if (ids.added.length + ids.changed.length + ids.removed.length === 0) return { ok: true, ...NOTHING };
    const before = own(this).scene;
    const after = this.read(model, before.revision + 1);
    this.history.push(snapshotOf(model));
    // Views redraw it whole, as after an undo; the caller gets only what the version changed.
    this.announce({ cause: 'edit', ...sceneIds(before, after) });
    return { ok: true, ...ids };
  }

  /** Without pasted images, unless for the text a `.studyflow.png` keeps. */
  toYaml({ pastedImages = false }: { pastedImages?: boolean } = {}): string {
    const { model } = own(this).scene;
    const { study, metamodel } = pastedImages ? model : withoutPastedImages(model);
    return studyText(study, metamodel);
  }

  /** Plain BPMN: an exchange as the task it is, and no pasted image. */
  toXml(): Promise<string> {
    return studyToXml(withoutPastedImages(own(this).scene.model));
  }

  /** The images the study still draws: what a `.studyflow.png` keeps. */
  pastedImages(): Map<string, Uint8Array> {
    const images = new Map<string, Uint8Array>();
    for (const id of pastedImageIds(this.model)) {
      const url = this.imageUrls.get(id);
      if (url) images.set(id, dataUrlToBytes(url));
    }
    return images;
  }

  /** Another object after a load, an undo or a redo; write through the verbs, `revise` among them. */
  get model(): StudyModel {
    return own(this).scene.model;
  }

  /** The element `id` names in {@link model}, drawn or not. */
  element(id: string): Element | undefined {
    return this.model.get(id);
  }

  /** Always the study's root, whatever a view shows. */
  get root(): ElementRecord {
    const { scene } = own(this);
    return recordOf(scene.model, scene.rootElement);
  }

  /** A shape, a flow, a caption, or the root. */
  get(id: string): ElementRecord | undefined {
    const { scene } = own(this);
    if (id === scene.rootElement.id) return this.root;
    const element = scene.elementsById.get(id);
    return element && recordOf(scene.model, element);
  }

  /** In document order; captions only with `kind: 'label'`; `type` is a BPMN type or a schema type; `within` reaches any depth. */
  list(filter: { kind?: 'node' | 'edge' | 'label'; type?: string; within?: string } = {}): ElementRecord[] {
    const { scene } = own(this);
    const within = filter.within === undefined ? undefined : scene.elementsById.get(filter.within);
    if (filter.within !== undefined && within?.kind !== 'node') return [];
    return [...scene.elementsById.values()]
      .filter((element) => (filter.kind ? element.kind === filter.kind : element.kind !== 'label'))
      .filter((element) => !within || isDescendantOf(element, within as SceneNode))
      .map((element) => recordOf(scene.model, element))
      .filter((record) => !filter.type || record.type === filter.type || record.extension === filter.type);
  }

  /** By the names `set` takes, with what each holds now. */
  attributes(id: string): AttributeRecord[] | undefined {
    const found = this.find(id);
    return found && attributesOf(this.model, found.element);
  }

  /** What `add`, `append` and `replace` can make: the BPMN shape types, the schema types extending them, the templates. */
  catalog(): Catalog {
    return installedCatalog(this.model.metamodel.catalog);
  }

  /** Run a tool as an MCP client calls one: `args` checked against its schema, a write all or nothing. */
  call(name: string, args: unknown = {}): ToolResult {
    if (isStepTool(name)) return this.atomic(() => runStep(this, name, args));
    const misfit = misfitOf(name, args);
    return misfit ? refused(misfit) : runRead(this, name, args);
  }

  /** Writes nothing. Leave out what is undecided to ask about any: `can('append', { from })` asks whether anything may follow. */
  can(tool: StepTool, args: Record<string, unknown>): Verdict {
    if (!(ASKABLE_TOOLS as readonly string[]).includes(tool)) {
      // The rules answer only for these three: any other write runs on a throwaway copy.
      const copy = Study.of(modelOfSnapshot(this.history.now, this.model.metamodel), this.options);
      const outcome = copy.call(tool, args);
      return outcome.ok ? { ok: true } : { ok: false, reason: (outcome as Verdict).reason };
    }
    const checked = misfitOf(tool, args, ['to', 'type'])
      ?? (tool === 'append' ? this.appending(args as never) : tool === 'connect' ? this.connecting(args as never) : this.replacing(args as never));
    return typeof checked === 'string' ? { ok: false, reason: checked } : { ok: true };
  }

  /** What an element of `type` (and `extension`) would take, before one exists, as `set` takes it. */
  describe(args: { type: string; extension?: string }): ToolResult {
    return describeType(this.model, args);
  }

  /** Who takes a choreography task's bands (core's `setBandsIn`); an actor a band names anew gets a collapsed pool (`actors.ts`). */
  bands({ id, ...change }: { id: string } & BandsChange): StudyResult {
    const found = this.find(id);
    if (!found) return refused(`no element '${id}'`);
    const { model } = this;
    if (model.host(found.element) !== BPMN.ChoreographyTask) return refused(`'${id}' is no choreography task: it has no bands`);
    for (const band of [change.top, change.bottom]) {
      const named = band && 'participant' in band ? model.get(band.participant) : undefined;
      if (band && 'participant' in band && (!named || model.host(named) !== BPMN.Participant)) return refused(`no participant '${band.participant}'`);
    }
    const kinds = new Set(participantKinds(model.metamodel.catalog).map((kind) => kind.id));
    for (const kind of Object.values(change.kinds ?? {})) {
      if (kind && !kinds.has(kind)) return refused(`no participant kind '${kind}': ${[...kinds].join(', ') || 'no schema declares one'}`);
    }
    return this.revise(id, (task, held, ids) => setBandsIn(held, task, ids, change));
  }

  /** The item definition of `structure`, one per document, is made on first use; an empty `structure` unsets it. */
  item({ id, structure }: { id: string; structure: string }): StudyResult {
    const found = this.find(id);
    if (!found) return refused(`no element '${id}'`);
    const { model } = this;
    const carries = model.host(found.element) === BPMN.MessageFlow;
    if (!carries && !model.property(found.element, 'itemSubjectRef')) {
      return refused(`'${id}' is no message flow, property or data object: it holds no item`);
    }
    return this.revise(id, (element, held, ids) => (carries ? setMessageItemIn : setItemSubjectIn)(held, ids, element, structure.trim()));
  }

  /** Goes up by one on every change. */
  get revision(): number {
    return own(this).scene.revision;
  }

  /** Refuses an attribute neither a schema nor BPMN gives; a structured value or a reference is spelled as in `.studyflow.yaml`. */
  set({ id, attribute, value }: { id: string; attribute: string; value: unknown }): StudyResult {
    const found = this.find(id);
    if (!found) return refused(`no element '${id}'`);
    const { model } = this;
    const { element } = found;
    const store = model.host(element) === BPMN.DataStore ? element : storeOf(model, element);
    if (store && toLocalName(attribute) === 'name') {
      return this.within(`set:${id}:${attribute}`, () => this.nameStore(store, typeof value === 'string' ? value : ''));
    }
    // A key as the file writes it (`timer`, `inputs`) names the property BPMN calls by its own name.
    const named = attributeOf(model, element, attribute);
    const given = declares(model, element, attribute);
    if (!given && !(named && declares(model, element, named.name))) return refused(`no schema gives '${id}' an attribute '${attribute}'`);
    const local = !given && named ? named.name : toLocalName(attribute);
    // A part is kept in the whole it spells (`runtime` in `implementation`), so it takes only what that can say.
    const composed = model.metamodel.catalog.composedOf(model.extensionType(element));
    if (value && composed?.parts.some((part) => part.name === local)
      && partsOf(composed, model.recomposed(element, { [local]: value }))[local] !== String(value)) {
      return refused(`'${id}' cannot have ${local} ${JSON.stringify(value)}: its ${composed.name} is written ${composed.template}`);
    }
    // An event's kind, and the loop marker (`true` a bare standard loop), are written as the file spells them.
    const kind = !!named && (named.name === 'loopCharacteristics' || (named.name === 'eventDefinitions' && named.key !== named.name));
    const property = model.property(element, local);
    // An element or a reference is written as the file spells it; text held in an element (an expression) is written in place.
    const held = [element[local]].flat()[0];
    const text = typeof held === 'string' || (isElement(held) && (model.isA(held, BPMN.Expression) || model.isA(held, BPMN.Documentation)));
    const structured = !!property?.isReference || (isElement(held) && !text);
    // A list of plain values (a study's authors) is no structure: it is written in place, in the schema entry if there is one.
    const extension = model.extensionType(element);
    const declared = property ?? (extension ? model.metamodel.property(extension, local) : undefined);
    const plainList = Array.isArray(value) && value.every((item) => typeof item !== 'object') && !model.metamodel.has(declared?.type ?? '');
    if (kind || (value === null ? structured : (typeof value === 'object' && !plainList) || property?.isReference)) {
      return this.spell(element, named && !given ? named.key : local, value, found.drawn?.id ?? this.root.id);
    }
    // Typing into one attribute is one undo step, however many keystrokes wrote it.
    return this.within(`set:${id}:${attribute}`, () => this.commit(() => {
      const written = value === '' || value === null || value === undefined || (Array.isArray(value) && value.length === 0) ? undefined
        : property?.isMany && typeof value === 'string' ? [value] : value as Value;
      if (model.stated(element, local) === written) return;
      model.setAttribute(element, local, written);
      this.touched(found.drawn, [element]);
    }));
  }

  /** Patch that one key of the study's tree and read it all back, so what `value` names must exist; a new warning refuses it. */
  private spell(element: Element, attribute: string, value: unknown, about: string): StudyResult {
    const { model } = this;
    const read = (doc: YamlDoc): { model: StudyModel; warnings: string[] } => {
      const warnings: string[] = [];
      return { model: new StudyModel(readStudy(doc, model.metamodel, (warning) => warnings.push(warning)), model.metamodel), warnings };
    };
    const doc = JSON.parse(this.history.now) as YamlDoc;
    const known = new Set(read(JSON.parse(this.history.now) as YamlDoc).warnings);
    if (!patchDoc(doc, model, element, attribute, value)) return refused(`'${attribute}' of '${element.id}' is not written this way: edit it in the study`);
    let patched: ReturnType<typeof read>;
    try {
      patched = read(doc);
    } catch (error) {
      return refused(error instanceof Error ? error.message : String(error));
    }
    const misread = patched.warnings.find((warning) => !known.has(warning));
    if (misread) return refused(misread);
    this.read(patched.model, own(this).scene.revision + 1);
    this.history.push(snapshotOf(patched.model));
    // Views redraw the new model whole; the caller gets only what was written.
    this.announce({ cause: 'edit', ...revisedIds(model, patched.model) });
    return { ok: true, added: [], changed: [about], removed: [] };
  }

  /** `band` renames instead the participant a choreography task's band shows; an empty name clears it. */
  rename(args: { id: string; name: string; band?: 'top' | 'bottom' }): StudyResult {
    const { scene, mutator } = own(this);
    const element = scene.elementsById.get(args.id);
    if (!element || element.kind === 'label') return refused(`no shape or flow '${args.id}'`);
    if (isPastedImage(element.element)) return refused(`'${args.id}' is a pasted image: it has no text`);
    if (args.band && element.kind !== 'node') return refused(`'${args.id}' is a flow: it has no bands`);
    const store = args.band ? undefined : storeOf(scene.model, element.element);
    if (store) return this.nameStore(store, args.name.trim());
    return this.commit(() => {
      if (args.band && element.kind === 'node') mutator.setBandName(element, args.band, args.name.trim());
      else mutator.setName(element, args.name.trim());
    });
  }

  /** Its name is what every reference to it shows, and what a formula cites it by. */
  private nameStore(store: Element, name: string): StudyResult {
    const why = storeNameRefused(this.model, store, name);
    if (why) return refused(why);
    return this.commit(() => own(this).mutator.nameStore(store, name));
  }

  /** One commit of what `write` changes, found by comparing texts; edits of one `run` in a row are one undo step. Not a tool. */
  revise(id: string, write: (element: Element, model: StudyModel, ids: Ids) => void, run?: string): StudyResult {
    const found = this.find(id);
    if (!found) return refused(`no element '${id}'`);
    const { scene, mutator } = own(this);
    const { model } = scene;
    const edit = (): StudyResult => this.commit(() => {
      const before = textsOf(model);
      write(found.element, model, mutator.ids.minter);
      model.reindex();
      const after = textsOf(model);
      const changed = [...new Set([...before.keys(), ...after.keys()])].filter((key) => before.get(key) !== after.get(key));
      if (changed.length === 0) return;
      this.touched(found.drawn, changed.map((key) => model.get(key)).filter((element): element is Element => !!element));
    });
    return run === undefined ? edit() : this.within(`revise:${id}:${run}`, edit);
  }

  /** `revise` folded into the last undo step, for what is written beside the edits (a save's provenance stamp). Not a tool. */
  amend(id: string, write: (element: Element, model: StudyModel, ids: Ids) => void): StudyResult {
    let result: StudyResult | undefined;
    this.history.amend(() => {
      result = this.revise(id, write);
    });
    return result!;
  }

  /** A container named by id takes what fits however it is drawn; one found under `at` only when drawn open. */
  private target(into: string | undefined, at: Point | undefined): string | { container?: SceneNode; context: RuleElement } {
    const { scene } = own(this);
    if (into === undefined || into === scene.rootElement.id) {
      const container = into === undefined && at ? containerOf(hitTest(scene, at)) : undefined;
      return { container, context: container ?? scene.rootElement };
    }
    const named = scene.elementsById.get(into);
    return named?.kind === 'node' ? { container: named, context: openForDrop(named)! } : `no container '${into}'`;
  }

  /** Without `into` (the root's id for the top level) it lands in what is under `at`; without `at`, right of the rightmost shape. */
  add(args: NewElement & { id?: string; at?: Point; into?: string }): StudyResult {
    const { scene, rules } = own(this);
    const shape = shapeFor(scene.model.metamodel.catalog, args);
    if (typeof shape === 'string') return refused(shape);
    if (this.taken(args.id)) return refused(`the id '${args.id}' is taken`);
    const target = this.target(args.into, args.at);
    if (typeof target === 'string') return refused(target);
    const { container, context } = target;
    const prototype = prototypeOf(shape);
    const verdict = rules.canCreate(prototype, context, { root: scene.rootElement });
    if (!verdict) return refused(`a ${shape.type} cannot go ${container ? `into '${container.id}'` : 'at the top level'}`);
    const at = args.at ?? freeSpot(scene, container, prototype, prototype.type);
    const place = verdict === 'attach' && container ? { attachTo: container } : container ? { parent: container } : {};
    return this.commit(() => this.drop(args, prototype, at, place));
  }

  /** One gap right of `from`, clear of what shares its plane. */
  append(args: NewElement & { from: string; id?: string }): StudyResult {
    const { scene } = own(this);
    const checked = this.appending(args);
    if (typeof checked === 'string') return refused(checked);
    const { source, shape } = checked;
    if (!shape) return refused('give a type or a template');
    if (this.taken(args.id)) return refused(`the id '${args.id}' is taken`);
    const prototype = prototypeOf(shape);
    const at = appendSpot(scene, source, prototype, prototype.type);
    return this.commit(() => {
      const node = this.drop(args, prototype, at, source.parent ? { parent: source.parent } : {});
      this.link(source, node);
      return node;
    });
  }

  /** The flow keeps its name and condition and ends at the new step; what lies past moves on when the ends sit too close. */
  insert(args: NewElement & { into: string; id?: string }): StudyResult {
    const { scene, rules } = own(this);
    const { into, ...what } = args;
    const flow = scene.elementsById.get(into);
    const source = flow?.kind === 'edge' ? flow.source : undefined;
    const target = flow?.kind === 'edge' ? flow.target : undefined;
    if (flow?.type !== BPMN.SequenceFlow || source?.kind !== 'node' || target?.kind !== 'node') return refused(`no sequence flow '${into}'`);
    const shape = shapeFor(scene.model.metamodel.catalog, what as NewElement);
    if (typeof shape === 'string') return refused(shape);
    if (this.taken(args.id)) return refused(`the id '${args.id}' is taken`);
    const prototype = prototypeOf(shape);
    const probe: RuleElement = { type: prototype.type, element: prototype.element, parent: source.parent };
    if (!rules.canConnect(source, probe) || !rules.canConnect(probe, target)) {
      return refused(`a ${shape.type} cannot go between '${source.id}' and '${target.id}'`);
    }
    const across = Math.abs(target.x + target.width / 2 - (source.x + source.width / 2))
      >= Math.abs(target.y + target.height / 2 - (source.y + source.height / 2));
    const room = across ? target.x - (source.x + source.width) : target.y - (source.y + source.height);
    const needed = (across ? prototype.width : prototype.height) + 2 * APPEND_DISTANCE - room;
    const siblings = (source.parent ?? scene.rootElement).children;
    const past = needed <= 0 ? [] : siblings
      .filter((node): node is SceneNode => node.kind === 'node' && node.type !== BPMN.BoundaryEvent)
      .filter((node) => (across ? node.x >= target.x : node.y >= target.y))
      .map((node) => node.id);
    return this.atomic(() => {
      if (past.length > 0) {
        const moved = this.move({ ids: past, by: across ? { x: needed, y: 0 } : { x: 0, y: needed } });
        if (!moved.ok) return moved;
      }
      const at = flowMiddle((scene.elementsById.get(into) as SceneEdge).waypoints);
      const added = this.add({ ...what, at, into: source.parent?.id ?? scene.rootElement.id } as NewElement & { at: Point; into: string });
      if (!added.ok || added.id === undefined) return added;
      const rewired = this.reconnect({ id: into, to: added.id });
      if (!rewired.ok) return rewired;
      const linked = this.connect({ from: added.id, to: target.id });
      return linked.ok ? { ...linked, id: added.id } : linked;
    });
  }

  /** The rules pick the kind: a sequence or message flow, a data or plain association. */
  connect(args: { from: string; to: string; id?: string }): StudyResult {
    const checked = this.connecting(args);
    if (typeof checked === 'string') return refused(checked);
    const { source, target } = checked;
    if (!target) return refused(`no shape '${args.to}'`);
    if (this.taken(args.id)) return refused(`the id '${args.id}' is taken`);
    return this.commit(() => this.link(source, target, args.id));
  }

  /** A new shape in its stead, keeping its name, its centre and its flows. */
  replace(args: NewShape & { id: string }): StudyResult {
    const { scene, mutator } = own(this);
    const checked = this.replacing(args);
    if (typeof checked === 'string') return refused(checked);
    const { node, prototype } = checked;
    if (!prototype) return refused('give a type');
    if (prototype.type === node.type && prototype.extensionType === scene.model.extensionType(node.element)
      && eventDefinitionTypeOf(prototype.attrs as never) === eventDefinitionTypeOf(node.element)) {
      return { ok: true, id: node.id, ...NOTHING };
    }
    const size = categoryOf(prototype.type) === categoryOf(node.type)
      ? { width: node.width, height: node.height }
      : defaultSizeFor(prototype.type, prototype.isExpanded);
    const name = node.element.name;
    const attrs = { ...prototype.attrs, ...(typeof name === 'string' && name ? { name } : {}) };
    const spec: AddShapeSpec = {
      ...shapeSpec({ ...prototype, ...size }, { x: node.x + node.width / 2, y: node.y + node.height / 2 }),
      ...(Object.keys(attrs).length > 0 ? { attrs } : {}),
      ...(node.parent ? { parent: node.parent } : {}),
    };
    return this.commit(() => {
      const shape = mutator.addShape(spec);
      for (const edge of [...node.incoming]) mutator.reconnect(edge, { target: shape });
      for (const edge of [...node.outgoing]) mutator.reconnect(edge, { source: shape });
      mutator.deleteElements([node]);
      mutator.commit(rerouteEdges(edgesAffectedBy([shape]), { obstacles: obstaclesIn(scene, planeOf(shape)) }));
      return shape;
    });
  }

  /** Contents and flows go along, the flows routed afresh; `into` (the root's id for the top level) rehomes them. */
  move(args: { ids: string[]; by: Point; into?: string }): StudyResult {
    const { scene, mutator, rules } = own(this);
    const found = this.elements(args.ids);
    if (typeof found === 'string') return refused(`no element '${found}'`);
    const flow = found.find((element) => element.kind === 'edge');
    if (flow) return refused(`'${flow.id}' is a flow: it moves with its ends, and reroute moves its route`);
    const movable = found as Movable[];
    const nodes = movable.filter((element): element is SceneNode => element.kind === 'node');
    // The shapes that move by themselves: not those inside another that moves; the boundary events on them go along.
    const roots = nodes.filter((node) => !nodes.some((other) => other !== node && isDescendantOf(node, other)));
    const moving = [...roots, ...attachedTo(scene, roots)];
    const target = this.target(args.into, undefined);
    if (typeof target === 'string') return refused(target);
    const into = target.container;
    if (args.into !== undefined && !rules.canMove(moving, into ?? scene.rootElement)) {
      return refused(`${roots.map((node) => `'${node.id}'`).join(', ')} cannot go ${into ? `into '${into.id}'` : 'to the top level'}`);
    }
    return this.commit(() => {
      mutator.commit(moveBy(scene, movable, args.by, (shapes) => obstaclesIn(scene, shapes[0] && planeOf(shapes[0]), shapes)));
      const rehomed = args.into === undefined ? [] : moving.filter((node) => node.parent !== into);
      if (rehomed.length > 0) mutator.reparent(rehomed, into);
    });
  }

  /** As the rules allow its kind of flow; routed afresh unless `waypoints` are given. */
  reconnect(args: { id: string; from?: string; to?: string; waypoints?: Point[] }): StudyResult {
    const { scene, mutator, rules } = own(this);
    const edge = scene.elementsById.get(args.id);
    if (edge?.kind !== 'edge') return refused(`no flow '${args.id}'`);
    if (args.from === undefined && args.to === undefined) return refused('give the new end: from, to, or both');
    const source = args.from === undefined ? edge.source : scene.elementsById.get(args.from);
    const target = args.to === undefined ? edge.target : scene.elementsById.get(args.to);
    if (source?.kind !== 'node') return refused(`no shape '${args.from ?? edge.source?.id}'`);
    if (target?.kind !== 'node') return refused(`no shape '${args.to ?? edge.target?.id}'`);
    if (!rules.canReconnect(edge, source, target)) return refused(`a ${edge.type} cannot run from '${source.id}' to '${target.id}'`);
    return this.commit(() => {
      mutator.reconnect(edge, { source, target }, args.waypoints ?? routeFor(edge.type, source, target));
    });
  }

  resize(args: { id: string; bounds: Bounds }): StudyResult {
    const { scene, mutator, rules } = own(this);
    const node = scene.elementsById.get(args.id);
    if (node?.kind !== 'node') return refused(`no shape '${args.id}'`);
    if (!rules.canResize(node)) return refused(`'${args.id}' keeps its size`);
    return this.commit(() => {
      mutator.setNodeBounds(node, args.bounds);
    });
  }

  /** Without `waypoints`, routed squarely between its ends. */
  reroute(args: { id: string; waypoints?: Point[] }): StudyResult {
    const { scene, mutator } = own(this);
    const edge = scene.elementsById.get(args.id);
    if (edge?.kind !== 'edge') return refused(`no flow '${args.id}'`);
    const { waypoints } = args;
    if (waypoints && waypoints.length < 2) return refused('a route runs through two waypoints at least');
    return this.commit(() => {
      if (waypoints) mutator.setEdgeWaypoints(edge, waypoints);
      else mutator.commit(rerouteEdges([edge], { obstacles: obstaclesIn(scene, planeOf(edge)) }));
    });
  }

  /** The README describes each `format`; without one, as the drawing runs. Shapes keep their sizes, every flow is routed anew. */
  layout(args: { format?: LayoutFormat } = {}): StudyResult {
    const { scene, mutator } = own(this);
    return this.commit(() => mutator.commit(autoLayout(scene, { format: args.format })));
  }

  /** A read: the shapes with their contents, boundary events and the flows between them, as a document `paste` takes. */
  copy(args: { ids: string[] }): { ok: true; yaml: string } | { ok: false; reason: string } {
    const found = this.elements(args.ids);
    if (typeof found === 'string') return { ok: false, reason: `no element '${found}'` };
    const yaml = copyOf(own(this).scene, args.ids);
    return yaml === undefined ? { ok: false, reason: 'nothing to copy: pools, lanes and a flow without its ends stay behind' } : { ok: true, yaml };
  }

  /** Without `at`, a step right of and below the original; a taken id is swapped for a fresh one, and code naming it follows. */
  paste(args: { yaml: string; at?: Point; into?: string }): StudyResult {
    const { scene, rules, mutator } = own(this);
    const target = this.target(args.into, args.at);
    if (typeof target === 'string') return refused(target);
    const { container, context } = target;
    const fragment = fragmentOf(args.yaml, scene.model, mutator.ids);
    if (typeof fragment === 'string') return refused(fragment);
    const shapes = fragment.rootElement.children.filter((element): element is SceneNode => element.kind === 'node');
    const misfit = shapes.find((shape) => !hostOf(fragment, shape) && !rules.canCreate(shape, context, { root: scene.rootElement }));
    if (misfit) return refused(`a ${misfit.type} cannot go ${container ? `into '${container.id}'` : 'at the top level'}`);
    const box = boundsOf(shapes)!;
    const by = args.at
      ? { x: Math.round(args.at.x - box.x - box.width / 2), y: Math.round(args.at.y - box.y - box.height / 2) }
      : { x: PASTE_STEP, y: PASTE_STEP };
    return this.commit(() => mutator.graft(fragment, container, by));
  }

  /** A unit per pixel, no side over {@link PASTED_IMAGE_SIDE}; where `add` would put it, else at the top level. Not a tool. */
  async pasteImage({ png, ...place }: { png: Uint8Array; at?: Point; into?: string }): Promise<StudyResult> {
    if (!isPng(png)) return refused('not a PNG');
    const image = await pastedImageId(png);
    this.imageUrls.set(image, pngToDataUrl(png));
    const size = pngSize(png);
    const scale = Math.min(1, PASTED_IMAGE_SIDE / Math.max(size.width, size.height));
    const width = Math.max(1, Math.round(size.width * scale));
    const height = Math.max(1, Math.round(size.height * scale));
    return this.atomic(() => {
      const what = { type: BPMN.TextAnnotation, attributes: pastedImageAttributes(image), ...place };
      // Over what holds no annotation (a task, another image), it still lands where it was pasted.
      const placed = this.add(what);
      const added = placed.ok || place.into !== undefined ? placed : this.add({ ...what, into: this.root.id });
      if (!added.ok) return added;
      const node = own(this).scene.elementsById.get(added.id!) as SceneNode;
      const bounds = { x: Math.round(node.x + node.width / 2 - width / 2), y: Math.round(node.y + node.height / 2 - height / 2), width, height };
      return { ...this.resize({ id: node.id, bounds }), id: node.id };
    });
  }

  /** Contents and flows go too; a caption's id clears the name it shows. */
  remove(args: { ids: string[] }): StudyResult {
    const { mutator } = own(this);
    const found = this.elements(args.ids);
    if (typeof found === 'string') return refused(`no element '${found}'`);
    const drawables = found.filter((element): element is Drawable => element.kind !== 'label');
    return this.commit(() => {
      for (const label of found) {
        if (label.kind === 'label' && !drawables.includes(label.owner)) mutator.setName(label.owner, '');
      }
      if (drawables.length > 0) mutator.deleteElements(drawables);
    });
  }

  /** `null` restores the stock colour and what is left out stays; a caption's id styles what it captions. */
  style(args: { ids: string[]; fill?: string | null; stroke?: string | null; font?: FontPatch }): StudyResult {
    const { mutator } = own(this);
    const found = this.elements(args.ids);
    if (typeof found === 'string') return refused(`no element '${found}'`);
    const colors: ElementColors = {};
    if ('fill' in args) colors.fill = args.fill;
    if ('stroke' in args) colors.stroke = args.stroke;
    return this.commit(() => {
      if (Object.keys(colors).length > 0) mutator.setColor(found, colors);
      if (args.font) mutator.setFont(found, args.font);
    });
  }

  /** A pool drawn open holds its actor's flow, and is given a process when it has none. */
  expand(args: { id: string }): StudyResult {
    return this.open(args.id, true);
  }

  /** A pool with no flow drawn closed is BPMN's black box, and its empty process goes. */
  collapse(args: { id: string }): StudyResult {
    return this.open(args.id, false);
  }

  /** One edit and one undo step, all or nothing: a refused step takes back those before it and says which it was, and why. */
  batch(args: { steps: { tool: string; args: unknown }[] }): StudyResult {
    return this.atomic(() => {
      for (const [index, step] of args.steps.entries()) {
        const outcome = runStep(this, step.tool, step.args);
        if (!outcome.ok) return refused(`step ${index + 1} (${step.tool}): ${outcome.reason}`);
      }
      return { ok: true, ...NOTHING };
    });
  }

  undo(): StudyResult {
    return this.travel(-1) ?? refused('nothing to undo');
  }

  redo(): StudyResult {
    return this.travel(1) ?? refused('nothing to redo');
  }

  get canUndo(): boolean {
    return this.history.canUndo;
  }

  get canRedo(): boolean {
    return this.history.canRedo;
  }

  /** Hear each change, once, in the order listeners subscribed; the returned function unsubscribes. */
  on(_event: 'change', listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Edit `model` from here on, and return its scene. */
  private read(model: StudyModel, revision: number): Scene {
    const { scene, drafted } = sceneOf(model, this.options);
    scene.revision = revision;
    scene.pastedImages = this.imageUrls;
    const mutator = new Mutator(scene, (commit) => this.edited(commit));
    internals.set(this, {
      scene,
      mutator,
      drafted,
      rules: this.rules,
      runAs: (key, edit) => this.history.runAs(key, edit),
      settle: (changed, rehome) => this.commit(() => {
        mutator.commit(changed);
        if (rehome && rehome.nodes.length > 0) mutator.reparent([...rehome.nodes], rehome.into);
      }),
    });
    return scene;
  }

  /** A caption stands for what it captions; an element no view draws comes without `drawn`. */
  private find(id: string): { drawn?: Drawable; element: Element } | undefined {
    const { scene } = own(this);
    if (id === scene.rootElement.id) return { element: scene.rootElement.element };
    const drawn = scene.elementsById.get(id);
    if (drawn) {
      const owner = drawn.kind === 'label' ? drawn.owner : drawn;
      return { drawn: owner, element: owner.element };
    }
    const element = scene.model.get(id);
    return element && { element };
  }

  /** Record a write of `elements` in the open commit, as what draws each of them: `about`, else the root. */
  private touched(about: Drawable | undefined, elements: readonly Element[]): void {
    const { scene, mutator } = own(this);
    const drawn = new Set<Drawable>();
    for (const element of elements) {
      const node = element.id ? scene.elementsById.get(element.id) : undefined;
      if (node && node.kind !== 'label') for (const shown of redrawn(scene, node)) drawn.add(shown);
      else if (scene.model.host(element) === BPMN.Participant && about?.kind === 'node') for (const task of tasksReferencing(scene, element, about)) drawn.add(task);
      else if (scene.model.host(element) === BPMN.DataStore) for (const shown of referencesTo(scene, element)) drawn.add(shown);
      else if (about) drawn.add(about);
    }
    mutator.commit(drawn.size > 0 ? [...drawn] : [scene.rootElement]);
  }

  /** One commit, which leaves every actor drawn (`actors.ts`); `id` is the element `edit` returns, if any. */
  private commit(edit: () => Drawable | undefined | void): StudyResult {
    const { mutator, scene } = own(this);
    this.takeCommitted();
    const made = mutator.batch(() => {
      const named = namedActors(scene);
      const result = edit();
      settleActors(mutator, scene, named);
      return result;
    });
    const commit = this.takeCommitted();
    return { ok: true, ...(made ? { id: made.id } : {}), ...(commit ? idsOf(commit) : NOTHING) };
  }

  /** The elements `ids` name, or the first id that names none. */
  private elements(ids: readonly string[]): SceneElement[] | string {
    const { scene } = own(this);
    const found: SceneElement[] = [];
    for (const id of ids) {
      const element = scene.elementsById.get(id);
      if (!element) return id;
      found.push(element);
    }
    return found;
  }

  private open(id: string, expanded: boolean): StudyResult {
    const { scene, mutator } = own(this);
    const node = scene.elementsById.get(id);
    if (node?.kind !== 'node' || !(isExpandable(node.type) || node.type === BPMN.Participant)) return refused(`'${id}' holds no contents to ${expanded ? 'show' : 'hide'}`);
    // A pool drawn closed is a black box: one with a flow inside stays open.
    if (node.type === BPMN.Participant && !expanded && node.children.some((child) => child.kind === 'node')) return refused(`'${id}' holds a flow: a pool with steps stays open`);
    return this.commit(() => {
      mutator.setExpanded(node, expanded);
    });
  }

  /** Or why `append` would refuse; without a shape or a template, whether anything may follow `from`. */
  private appending(args: { from: string } & Partial<NewShape> & { template?: string }): { source: Drawable; shape?: NewShape } | string {
    const { scene, rules } = own(this);
    const source = scene.elementsById.get(args.from);
    if (!source || source.kind === 'label') return `no element '${args.from}'`;
    const shape = 'type' in args || 'template' in args ? shapeFor(scene.model.metamodel.catalog, args as NewElement) : undefined;
    if (typeof shape === 'string') return shape;
    if (!rules.canAppendType(source, shape?.type)) return shape ? `nothing appends a ${shape.type} to '${args.from}'` : `nothing follows '${args.from}'`;
    return { source, ...(shape ? { shape } : {}) };
  }

  /** Or why `connect` would refuse; without `to`, whether any flow may leave `from`. */
  private connecting(args: { from: string; to?: string }): { source: Drawable; target?: SceneNode } | string {
    const { scene, rules } = own(this);
    const source = scene.elementsById.get(args.from);
    if (!source || source.kind === 'label') return `no element '${args.from}'`;
    if (args.to === undefined) return rules.canStartConnection(source) ? { source } : `nothing leaves '${args.from}'`;
    const target = scene.elementsById.get(args.to);
    if (target?.kind !== 'node') return `no shape '${args.to}'`;
    return rules.canConnect(source, target) ? { source, target } : `nothing connects '${args.from}' to '${args.to}'`;
  }

  /** Or why `replace` would refuse; without `type`, whether `id` may be retyped at all. */
  private replacing(args: { id: string } & Partial<NewShape>): { node: SceneNode; prototype?: CreatePrototype } | string {
    const { scene, rules } = own(this);
    const node = scene.elementsById.get(args.id);
    if (node?.kind !== 'node') return `no shape '${args.id}'`;
    if (args.type === undefined) return rules.canReplace(node) ? { node } : `'${args.id}' cannot be retyped`;
    const misfit = extensionMisfit(scene.model.metamodel.catalog, args as NewShape);
    if (misfit) return misfit;
    const prototype = prototypeOf(args as NewShape);
    return rules.canReplace(node, prototype.type) ? { node, prototype } : `'${args.id}' cannot become a ${args.type}`;
  }

  /** All or nothing: a refused run takes back what it wrote first. */
  private atomic(run: () => StudyResult): StudyResult {
    const before = this.history.now;
    let outcome = refused('nothing ran');
    // Held so listeners hear the edit once it stands, or only the step back when refused: a refused batch draws once.
    const held: StudyChange[] = [];
    this.holding = held;
    let result: StudyResult;
    try {
      result = this.commit(() => {
        outcome = run();
      });
    } finally {
      this.holding = undefined;
    }
    if (outcome.ok) {
      for (const change of held) this.announce(change);
      return { ...result, ...(outcome.id ? { id: outcome.id } : {}) };
    }
    if (this.history.now !== before) {
      this.travel(-1);
      this.history.truncate();
    }
    return outcome;
  }

  private taken(id: string | undefined): boolean {
    return id !== undefined && (this.element(id) !== undefined || own(this).scene.elementsById.has(id));
  }

  /** A template lays its elements out inside the new shape. */
  private drop(what: NewElement & { id?: string }, prototype: CreatePrototype, at: Point, place: Pick<AddShapeSpec, 'parent' | 'attachTo'>): SceneNode {
    const { scene, mutator, rules } = own(this);
    const template = 'template' in what ? findTemplate(scene.model.metamodel.catalog, what.template) : undefined;
    if (!template) return mutator.addShape({ ...shapeSpec(prototype, at, what.id), ...place });
    const build = buildTemplate(template, scene.model, mutator.ids);
    const node = mutator.addShape({ ...shapeSpec(prototype, at), type: scene.model.host(build.root), element: build.root, ...place });
    layOutTemplate(mutator, rules, node, build, (element) => scene.model.host(element));
    return node;
  }

  /** Nothing when the rules refuse. */
  private link(source: SceneNode | SceneEdge, target: SceneNode, id?: string): SceneEdge | undefined {
    const { mutator, rules } = own(this);
    const spec = rules.canConnect(source, target);
    if (!spec) return undefined;
    return mutator.addConnection({ type: spec.type, source, target, waypoints: routeFor(spec.type, routableEnd(source), target), ...(id ? { id } : {}) });
  }

  /** The commit made since the last take: none when nothing was written, or when a batch around this one is still open. */
  private takeCommitted(): Commit | undefined {
    const commit = this.committed;
    this.committed = undefined;
    return commit;
  }

  private within(key: string, edit: () => StudyResult): StudyResult {
    let result: StudyResult | undefined;
    this.history.runAs(key, () => {
      result = edit();
    });
    return result!;
  }

  /** What a commit touched leaves the draft, so its drawing is written to the DI; then the document goes into the history. */
  private edited(commit: Commit): void {
    this.committed = commit;
    const { scene, drafted } = own(this);
    for (const element of [...commit.added, ...commit.changed, ...commit.removed]) drafted.delete('owner' in element ? element.owner.id : element.id);
    writeLayout(scene, drafted);
    this.history.record(snapshotOf(scene.model));
    this.announce({ cause: 'edit', ...idsOf(commit) });
  }

  /** Nothing past either end of the history. */
  private travel(step: -1 | 1): StudyResult | undefined {
    const snapshot = this.history.travel(step);
    if (snapshot === undefined) return undefined;
    const model = modelOfSnapshot(snapshot, this.model.metamodel, this.options.onWarning);
    return { ok: true, ...this.swap(model, step < 0 ? 'undo' : 'redo') };
  }

  /** A load starts the history over. */
  private swap(model: StudyModel, cause: 'load' | 'undo' | 'redo'): ChangedIds {
    const before = own(this).scene;
    const after = this.read(model, before.revision + 1);
    if (cause === 'load') this.history.reset(snapshotOf(model));
    const change = sceneIds(before, after);
    this.announce({ cause, ...change });
    return change;
  }

  private announce(change: StudyChange): void {
    if (this.holding) {
      this.holding.push(change);
      return;
    }
    for (const listener of [...this.listeners]) listener(change);
  }
}

/** The references drawn for a data store, which an unnamed one draws the name of. */
function referencesTo(scene: Scene, store: Element): SceneNode[] {
  return [...scene.elementsById.values()].filter((element): element is SceneNode => element.kind === 'node'
    && scene.model.host(element.element) === BPMN.DataStoreReference && idsIn(element.element.dataStoreRef).includes(store.id!));
}

/** `node`, and whatever else draws its element. */
function redrawn(scene: Scene, node: Drawable): Drawable[] {
  // A participant's name is drawn on every choreography task it takes a band of.
  if (node.kind === 'node' && node.type === BPMN.Participant) return tasksReferencing(scene, node.element, node);
  const drawn = new Set<Drawable>([node]);
  // A flow draws its source's `default` as a slash, so every flow that leaves the source redraws.
  if (node.kind === 'node' && scene.model.property(node.element, 'default')) for (const edge of node.outgoing) drawn.add(edge);
  // A step may draw what the data it reads holds (a glyph a Parameters object sets).
  if (node.kind === 'node' && isDataShape(node.type)) {
    for (const element of scene.elementsById.values()) {
      if (element.kind !== 'node' || element === node) continue;
      if (listOf(element.element, 'dataInputAssociations').some((association) => idsIn(association.sourceRef).includes(node.id))) drawn.add(element);
    }
  }
  return [...drawn];
}

