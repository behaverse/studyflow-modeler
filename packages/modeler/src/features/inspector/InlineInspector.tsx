/**
 * The inline inspector: what a person sets on most steps, where the step is. While the inspector is closed it sits
 * under the context pad's actions (and in a plugin's view of a selected step): the step's name and the fields its
 * type's schema marks `showInline` (plugins/SCHEMAS.md), edited with the inspector's own inputs; All Properties opens
 * the inspector.
 */

import { useEffect, useReducer } from 'react';
import { Field } from '@headlessui/react';
import { useModeler } from '@modeler/app/useModeler';
import { ICONS } from '@modeler/app/icons';
import { inlineFields } from '@modeler/features/inspector/categories';
import { InspectorContext } from '@modeler/features/inspector/hooks';
import { AttributeInput } from '@modeler/features/inspector/registry';
import { field as fld, inline as s } from '@modeler/features/inspector/styles';
import { showInspector } from '@modeler/features/inspector/visibility';
import { t } from '@modeler/app/i18n';

/** The fields under the pad's actions, read again after every edit, and the way to the rest. */
export function InlineInspector({ id }: { id: string }) {
  const modeler = useModeler();
  const [, refresh] = useReducer((version: number) => version + 1, 0);
  useEffect(() => modeler.study.on('change', refresh), [modeler]);
  const { model } = modeler.study;
  const element = modeler.study.element(id);
  if (!element) return null;

  return (
    <InspectorContext.Provider value={{ element, model }}>
      <div className={s.fields} data-testid="inline-inspector">
        {inlineFields(model, element).map((attrDef) => (
          <Field key={`${id}:${attrDef.ns?.name ?? attrDef.name}`} className={fld.field}>
            <AttributeInput attrDef={attrDef} />
          </Field>
        ))}
      </div>
      <button type="button" className={s.more} onClick={() => showInspector(true)}>
        {t('All Properties')}<i className={ICONS.chevronRight} aria-hidden="true" />
      </button>
    </InspectorContext.Provider>
  );
}
