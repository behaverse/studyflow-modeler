/** A scope's properties, and the item a data store reference's store holds. */
import type { ChangeEvent, ReactNode } from 'react';
import { BPMN } from '@core/constants';
import { wiredPropertiesIn } from '@core/model/parameters';
import { useModeler } from '@modeler/app/useModeler';
import { editProperties, type ListEdit } from '@modeler/features/inspector/edits';
import { useInspectedElement, useInspectedModel } from '@modeler/features/inspector/hooks';
import { Combo } from '@modeler/features/inspector/pickers';
import { AddButton, GoTo, HelpTooltip, ListRow } from '@modeler/features/inspector/widgets';
import { getStateProperties, isScopeContainer, itemTypeOptions, storeFieldsOf, type StateProperty } from '@modeler/features/inspector/stateProperties';
import { field as s } from '@modeler/features/inspector/styles';
import { WrapInput } from '@modeler/features/inspector/WrapInput';
import { t } from '@modeler/app/i18n';


const changed = (value: string, commit: (next: string) => void) => (next: string) => {
  const trimmed = next.trim();
  if (trimmed !== value) commit(trimmed);
};

function NamedValues({ items, onEdit, children }: {
  items: StateProperty[];
  onEdit: (edit: ListEdit) => void;
  /** What follows the rows. */
  children?: ReactNode;
}) {
  const types = itemTypeOptions(useInspectedModel()).map((type) => ({ name: type, value: type }));
  return (
    <div data-testid="state-section" className={s.section}>
      {/* Deliberately not a headlessui Field: it would label every control with the list's name, losing each row's own. */}
      <div className={s.field}>
        <div className={s.wideLabel}>
          <HelpTooltip testId="state-scope-help" name={BPMN.Property} description={t('Values that last while this runs.')}>{t('Properties')}</HelpTooltip>
          <AddButton label={t('Add a property')} title={t('Add a property')} testId="add-property" onClick={() => onEdit({ action: 'add' })} />
        </div>
        {items.length > 0 && (
          <div className={s.boxList}>
            {items.map(({ id, name, itemType }) => {
              const label = t('Item type ({propertyId})', { propertyId: id });
              const retype = changed(itemType, (next) => onEdit({ action: 'retype', id, itemType: next }));
              return (
                <ListRow key={id} remove={t('Remove {name}', { name: name || id })} onRemove={() => onEdit({ action: 'remove', id })}>
                  <WrapInput
                    name={`property-${id}`}
                    aria-label={t('Property name ({id})', { id })}
                    placeholder={t('name')}
                    value={name}
                    onChange={(e: ChangeEvent<HTMLTextAreaElement>) => onEdit({ action: 'rename', id, name: e.target.value })}
                    className={s.stateNameInput}
                  />
                  <Combo
                    look="cell"
                    testId={`property-type-${id}`}
                    label={label}
                    chevron={t('Suggestions ({label})', { label })}
                    placeholder={t('untyped')}
                    none={t('untyped')}
                    offerTyped
                    value={itemType}
                    text={itemType}
                    options={types}
                    onPick={retype}
                    onType={retype}
                  />
                </ListRow>
              );
            })}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

/** The properties a scope declares, then those the Parameters wired into a sub-process set: listed too, read-only. */
export function StateSection() {
  const element = useInspectedElement();
  const model = useInspectedModel();
  const modeler = useModeler();
  if (!element || !isScopeContainer(model, element)) return null;
  const wired = wiredPropertiesIn(model, element);
  return (
    <NamedValues items={getStateProperties(model, element)} onEdit={(edit) => editProperties(modeler.study, String(element.id), edit)}>
      {wired.length > 0 && (
        <div className={s.boxList}>
          {wired.map(({ name, value, source }) => (
            <div key={`wired:${name}`} data-testid={`wired-property-${name}`} className={s.stateLocked}>
              <GoTo id={String(source.id)} title={t('Set by {source}', { source: String(source.name || source.id) })} />
              {name}
              <span className={s.stateLockedValue}>{typeof value === 'string' ? value : JSON.stringify(value)}</span>
            </div>
          ))}
        </div>
      )}
    </NamedValues>
  );
}

/** The store a data store reference shows, named by its caption: the item it holds, kept across participants and runs. */
export function DataStoreSection() {
  const element = useInspectedElement();
  const model = useInspectedModel();
  const modeler = useModeler();
  const store = element ? storeFieldsOf(model, element) : undefined;
  if (!store) return null;
  const types = itemTypeOptions(model).map((type) => ({ name: type, value: type }));
  const label = t('Item type ({propertyId})', { propertyId: store.name || store.id });
  const retype = changed(store.itemType, (structure) => modeler.study.item({ id: store.id, structure }));
  return (
    <div data-testid="data-store-field" className={s.field}>
      <div className={s.label}>
        <HelpTooltip testId="data-store-help" name={BPMN.DataStore} description={t('Values kept across participants and runs, cited by the name it shows. A step reaches them through this reference.')}>
          {t('Data store')}
        </HelpTooltip>
      </div>
      <div className={s.stateRow}>
        <Combo
          look="wide"
          testId="data-store-type"
          label={label}
          chevron={t('Suggestions ({label})', { label })}
          placeholder={t('untyped')}
          none={t('untyped')}
          offerTyped
          value={store.itemType}
          text={store.itemType}
          options={types}
          onPick={retype}
          onType={retype}
        />
      </div>
    </div>
  );
}
