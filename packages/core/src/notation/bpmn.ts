/** BPMN's packages as bpmn-moddle ships them, with the two colour vocabularies bpmn.io writes (bioc, color). */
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

/** A copy per call: a metamodel registers what it is given as its own. */
export function bpmnPackages(): PackageDef[] {
  return structuredClone(PACKAGES);
}

type Written = { name: string; superClass?: string[]; extends?: string[] };

/** A trait (a type that `extends`) is no type an element is, so it is left out. */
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

/** BPMN writes a data element's two super types either way round; reading this one last orders traits alike on a data
 * object and a reference to it. */
const HELD_LAST = BPMN.ItemAwareElement;

/** Most-derived first: an ancestor reached along two paths counts by the longer, so none precedes a type deriving from it. */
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

/** Each chain is most-derived first, without the type itself. */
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

/** A retype in place stays within the family: one across families rewires what an in-place swap cannot carry. */
export function bpmnFamilyOf(type: string | undefined): string | undefined {
  return type ? [BPMN.Activity, BPMN.ChoreographyActivity, BPMN.Event, BPMN.Gateway, BPMN.Artifact]
    .find((family) => isBpmnSubtypeOf(type, family)) : undefined;
}
