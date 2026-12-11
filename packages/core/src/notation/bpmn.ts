/**
 * BPMN's own types: the package definitions bpmn-moddle ships (BPMN 2.0, its diagram interchange in bpmndi, dc and di,
 * and the two colour vocabularies bpmn.io reads and writes, bioc and color), and what each type derives from, read
 * from those definitions. With the plugins' schemas they are every package a study's metamodel reads (`metamodelOf`).
 */
import bioc from 'bpmn-moddle/resources/bpmn-io/json/bioc.json';
import bpmn from 'bpmn-moddle/resources/bpmn/json/bpmn.json';
import bpmndi from 'bpmn-moddle/resources/bpmn/json/bpmndi.json';
import dc from 'bpmn-moddle/resources/bpmn/json/dc.json';
import di from 'bpmn-moddle/resources/bpmn/json/di.json';

import { BPMN, BPMNDI } from '@core/constants';
import type { PackageDef } from '@core/model/metamodel';

/** bpmn-moddle's "BPMN in Color" package, which it defines in its code rather than as a resource. */
const color: PackageDef = {
  name: 'BPMN in Color',
  uri: 'http://www.omg.org/spec/BPMN/non-normative/color/1.0',
  prefix: 'color',
  types: [
    { name: 'ColoredLabel', extends: [BPMNDI.BPMNLabel], properties: [{ name: 'color', isAttr: true, type: 'String' }] },
    {
      name: 'ColoredShape',
      extends: [BPMNDI.BPMNShape],
      properties: [{ name: 'background-color', isAttr: true, type: 'String' }, { name: 'border-color', isAttr: true, type: 'String' }],
    },
    { name: 'ColoredEdge', extends: [BPMNDI.BPMNEdge], properties: [{ name: 'border-color', isAttr: true, type: 'String' }] },
  ],
  enumerations: [],
  associations: [],
};

const PACKAGES = [bpmn, bpmndi, dc, di, bioc, color] as PackageDef[];

/** BPMN's packages, a copy per call: a metamodel registers what it is given as its own. */
export function bpmnPackages(): PackageDef[] {
  return structuredClone(PACKAGES);
}

/** A type as a package writes it, as far as its place among the others goes. */
type Written = { name: string; superClass?: string[]; extends?: string[] };

/** The super types each type names, by its qualified name. A trait, which extends other types, is no type an element is. */
function superTypesIn(packages: readonly PackageDef[]): Map<string, string[]> {
  const supers = new Map<string, string[]>();
  for (const { prefix, types } of packages) {
    for (const type of (types ?? []) as Written[]) {
      if (type.extends?.length) continue;
      supers.set(`${prefix}:${type.name}`, (type.superClass ?? []).map((name) => (name.includes(':') ? name : `${prefix}:${name}`)));
    }
  }
  return supers;
}

/**
 * A data element holds an item and sits somewhere, in a flow or at the root. BPMN writes those two super types either
 * way round (a data object's one way, a reference to it the other); here what it holds reads last, so a trait on
 * `bpmn:FlowElement` and one on this reach a data object and a reference to it in the same order.
 */
const HELD_LAST = BPMN.ItemAwareElement;

/**
 * Every ancestor of `type`, most-derived first: nearest first, where one reached along two paths counts by the
 * longer, so none comes before a type that derives from it; those equally near stay as `type` and its super types
 * write theirs.
 */
function ancestorsOf(type: string, supers: ReadonlyMap<string, readonly string[]>): string[] {
  const distance = new Map<string, number>();
  const climb = (from: string, at: number): void => {
    for (const parent of supers.get(from) ?? []) {
      distance.set(parent, Math.max(distance.get(parent) ?? 0, at));
      climb(parent, at + 1);
    }
  };
  climb(type, 1);
  // A map lists its keys in the order they were first set, and the sort keeps equals in that order.
  return [...distance.keys()].sort((a, b) => distance.get(a)! - distance.get(b)! || Number(a === HELD_LAST) - Number(b === HELD_LAST));
}

const SUPER_TYPES = superTypesIn(PACKAGES);

/** The ancestors of every type of BPMN's packages ({@link ancestorsOf}): each chain is most-derived first and excludes the type itself. */
export const BPMN_ANCESTORS: Record<string, string[]> = Object.fromEntries(
  [...SUPER_TYPES.keys()].map((type) => [type, ancestorsOf(type, SUPER_TYPES)]),
);

export function bpmnSelfAndAncestors(type: string): string[] {
  const chain = BPMN_ANCESTORS[type];
  return chain ? [type, ...chain] : [type];
}

export function isBpmnSubtypeOf(type: string, ancestor: string): boolean {
  return type === ancestor || (BPMN_ANCESTORS[type] ?? []).includes(ancestor);
}

/** The family a BPMN type belongs to (an activity, a choreography activity, an event, a gateway, an artifact). A
 * retype offered in place stays within the family, since one across families rewires what an in-place swap cannot carry. */
export function bpmnFamilyOf(type: string | undefined): string | undefined {
  return type ? [BPMN.Activity, BPMN.ChoreographyActivity, BPMN.Event, BPMN.Gateway, BPMN.Artifact]
    .find((family) => isBpmnSubtypeOf(type, family)) : undefined;
}
