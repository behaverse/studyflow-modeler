import { BPMN } from '@core/constants';

/**
 * YAML spells a foreign element by its attributes and its children's texts, so one with deeper children (Camunda's
 * `camunda:inputOutput`) could be saved but not read back.
 */
export function dropForeignElements(definitions: any, onWarning?: (message: string) => void): void {
  const spellable = (el: any): boolean => (el.$children ?? []).every((child: any) =>
    !child.$children?.length && Object.keys(child).every((key) => key.startsWith('$')));
  const visit = (el: any): void => {
    for (const p of el.$descriptor?.properties ?? []) {
      if (p.isReference) continue;
      const value = el[p.name];
      for (const child of Array.isArray(value) ? [...value] : [value]) {
        if (!child?.$descriptor) continue;
        if (!child.$descriptor.isGeneric) {
          visit(child);
          continue;
        }
        if (spellable(child)) continue;
        const owner = el.$type === BPMN.ExtensionElements ? el.$parent : el;
        onWarning?.(`${owner?.id ?? owner?.$type}: <${child.$type}> is from a namespace no loaded schema declares, and holds more than YAML spells of one; it was dropped`);
        if (Array.isArray(value)) value.splice(value.indexOf(child), 1);
        else el.set(p.name, undefined);
        if (el.$type === BPMN.ExtensionElements && value.length === 0) el.$parent?.set('extensionElements', undefined);
      }
    }
  };
  visit(definitions);
}
