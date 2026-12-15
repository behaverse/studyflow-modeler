/** Under the context pad while the inspector is closed: a step's name and the fields its schema marks `showInline`. */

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
