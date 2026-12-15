/** A scope's properties, the study's data stores, and the store a data store reference shows. */
import type { ChangeEvent, ReactNode } from 'react';
import { BPMN } from '@core/constants';
import { wiredPropertiesIn } from '@core/model/parameters';
import { useModeler } from '@modeler/app/useModeler';
import { editDataStores, editProperties, setDataStore, type ListEdit } from '@modeler/features/inspector/edits';
import { useInspectedElement, useInspectedModel } from '@modeler/features/inspector/hooks';
import { Combo } from '@modeler/features/inspector/pickers';
import { AddButton, GoTo, HelpTooltip, ListRow } from '@modeler/features/inspector/widgets';
import { getDataStores, getStateProperties, isScopeContainer, itemTypeOptions, storeOf, type StateProperty } from '@modeler/features/inspector/stateProperties';
import { field as s } from '@modeler/features/inspector/styles';
import { WrapInput } from '@modeler/features/inspector/WrapInput';
import { t } from '@modeler/app/i18n';

const LISTS = {
  property: {
    section: 'state-section', help: 'state-scope-help', type: BPMN.Property, label: t('Properties'), add: t('Add a property'), addId: 'add-property',
    description: t('Values that last while this runs.'),
    nameLabel: (id: string) => t('Property name ({id})', { id }),
  },
  store: {
    section: 'data-stores-section', help: 'data-stores-help', type: BPMN.DataStore, label: t('Data stores'), add: t('Add a data store'), addId: 'add-data-store',
    description: t('Values kept across participants and runs. A step reaches one through a data store.'),
    nameLabel: (id: string) => t('Data store name ({id})', { id }),
  },
} as const;

const changed = (value: string, commit: (next: string) => void) => (next: string) => {
  const trimmed = next.trim();
  if (trimmed !== value) commit(trimmed);
};

function NamedValues({ kind, items, onEdit, children }: {
  kind: keyof typeof LISTS;
  items: StateProperty[];
  onEdit: (edit: ListEdit) => void;
  /** What follows the rows. */
  children?: ReactNode;
}) {
  const list = LISTS[kind];
  const types = itemTypeOptions(useInspectedModel()).map((type) => ({ name: type, value: type }));
  return (
    <div data-testid={list.section} className={s.section}>
      {/* Deliberately not a headlessui Field: it would label every control with the list's name, losing each row's own. */}
      <div className={s.field}>
        <div className={s.wideLabel}>
          <HelpTooltip testId={list.help} name={list.type} description={list.description}>{list.label}</HelpTooltip>
          <AddButton label={list.add} title={list.add} testId={list.addId} onClick={() => onEdit({ action: 'add' })} />
        </div>
        {items.length > 0 && (
          <div className={s.boxList}>
            {items.map(({ id, name, itemType }) => {
              const label = t('Item type ({propertyId})', { propertyId: id });
              const retype = changed(itemType, (next) => onEdit({ action: 'retype', id, itemType: next }));
              return (
                <ListRow key={id} remove={t('Remove {name}', { name: name || id })} onRemove={() => onEdit({ action: 'remove', id })}>
                  <WrapInput
                    name={`${kind}-${id}`}
                    aria-label={list.nameLabel(id)}
                    placeholder={t('name')}
                    value={name}
                    onChange={(e: ChangeEvent<HTMLTextAreaElement>) => onEdit({ action: 'rename', id, name: e.target.value })}
                    className={s.stateNameInput}
                  />
                  <Combo
                    look="cell"
                    testId={`${kind}-type-${id}`}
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
    <NamedValues kind="property" items={getStateProperties(model, element)} onEdit={(edit) => editProperties(modeler.study, String(element.id), edit)}>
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

/** Shown on the study's root, beside its process's properties. */
export function DataStoresSection() {
  const element = useInspectedElement();
  const model = useInspectedModel();
  const modeler = useModeler();
  if (!element || element.id !== model.primaryRoot()?.id) return null;
  return <NamedValues kind="store" items={getDataStores(model)} onEdit={(edit) => editDataStores(modeler.study, edit)} />;
}

/** The data store a reference shows: one the study declares, or a name typed to declare one. */
export function DataStoreReferenceSection() {
  const element = useInspectedElement();
  const model = useInspectedModel();
  const modeler = useModeler();
  if (!element || !model.isA(element, BPMN.DataStoreReference)) return null;

  const store = storeOf(model, element);
  const shown = store ? String(store.name || store.id) : '';
  const names = getDataStores(model).map((declared) => declared.name || declared.id);
  const show = changed(shown, (name) => setDataStore(modeler.study, String(element.id), name));
  return (
    <div data-testid="data-store-field" className={s.field}>
      <div className={s.label}>{t('Data store')}</div>
      <div className={s.stateRow}>
        <Combo
          look="wide"
          testId="data-store-name"
          label={t('Data store')}
          chevron={t('Suggestions ({label})', { label: t('Data store') })}
          placeholder={t('none')}
          none={t('none')}
          offerTyped
          value={shown}
          text={shown}
          options={names.map((name) => ({ name, value: name }))}
          onPick={show}
          onType={show}
        />
      </div>
    </div>
  );
}
