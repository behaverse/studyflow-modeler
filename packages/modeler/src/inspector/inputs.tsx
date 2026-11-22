import type { AttributeSpec } from '@core/notation';
import {
  Checkbox,
  Combobox,
  ComboboxButton,
  ComboboxInput,
  ComboboxOption,
  ComboboxOptions,
  Field,
  Label,
  Listbox,
  ListboxButton,
  ListboxOption,
  ListboxOptions,
  Textarea,
} from '@headlessui/react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { attributeLabel, t } from '@modeler/i18n';
import { ICONS } from '@modeler/icons';
import { PLACEHOLDER } from '@core/placeholder';
import { feelSyntaxError } from '@core/expression/feel';
import { parseChecklistLines, serializeChecklistLines, type ChecklistLine } from '@core/document';
import { executeCommand } from '@modeler/commandBus';
import { useModeler } from '@modeler/app/useModeler';
import { useAttributeState, useInspectedElement, useInspectedModel } from '@modeler/inspector/hooks';
import { readAttribute } from '@core/model/index';
import { filterOptions, resolveTyped, toggleLiteral, toOptions, type Option } from '@modeler/inspector/options';
import { CheckIcon, HelpTooltip } from '@modeler/inspector/widgets';
import { field as s } from '@modeler/inspector/styles';
import { WrapInput } from '@modeler/inspector/WrapInput';

type Props = { attrDef: AttributeSpec };

/** An expression field. Every Studyflow expression is FEEL; text that is not valid FEEL shows why beside the field. */
export function ExpressionRow({ name, placeholder, value, onCommit }: {
  name: string;
  placeholder?: string;
  value: string;
  onCommit: (next: string) => void;
}) {
  const error = value.trim() ? feelSyntaxError(value.replace(PLACEHOLDER, (_match, path: string) => path)) : undefined;
  return (
    <div className="flex items-stretch gap-1">
      <span
        title={error ?? t('FEEL, the expression language of DMN, in every runtime')}
        className={`shrink-0 w-11 grid place-items-center rounded-md border border-line bg-field
          text-[0.6875rem] ${error ? 'text-danger-600' : 'text-ink-muted'}`}
      >
        {t('FEEL')}</span>
      <Textarea
        invalid={Boolean(error)}
        name={name}
        rows={1}
        placeholder={placeholder}
        value={value}
        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => onCommit(e.target.value.replace(/\s*\n\s*/g, ' '))}
        className={`${s.textInput} flex-1`}
      />
    </div>
  );
}

export function ExpressionInput({ attrDef }: { attrDef: AttributeSpec }) {
  const element = useInspectedElement();
  const model = useInspectedModel();
  const modeler = useModeler();
  const attributeName = attrDef.ns?.name ?? attrDef.name;

  const raw = readAttribute(model, element, attributeName);
  const value = typeof raw === 'string' ? raw : '';

  return (
    <Field className={s.field}>
      <Label className={s.label}>
        {attributeLabel(attrDef)}
        <HelpTooltip name={attributeName} description={attrDef?.description} />
      </Label>
      <ExpressionRow
        name={attributeName}
        value={value}
        onCommit={(next) => {
          executeCommand(modeler, { type: 'UpdateAttribute', element, attributeName, value: next });
        }}
      />
    </Field>
  );
}

function toArray(raw: any): string[] {
  if (Array.isArray(raw)) return raw.map((item) => (item == null ? '' : String(item)));
  if (raw == null || raw === '') return [];
  return [String(raw)];
}

/** An enum list: one checkbox per literal, kept in the schema's order; values the schema does not name are kept too. */
export function EnumListInput({ attrDef }: Props) {
  const { value: values, commit } = useAttributeState<string[]>(attrDef, toArray);
  const { catalog } = useInspectedModel().metamodel;
  const name = attrDef.ns.name;
  const options = toOptions(catalog.enumOf(attrDef.type)?.literals);

  return (
    <>
      <Label className={s.label}>
        {attributeLabel(attrDef)}
        <HelpTooltip name={name} description={attrDef?.description} wide={false} />
      </Label>
      <div className={s.arrayList}>
        {options.map((option) => (
          <Field key={option.value} className={s.booleanGroup}>
            <Checkbox checked={values.includes(option.value)} onChange={() => commit(toggleLiteral(options, values, option.value))} className={s.checkbox}>
              <CheckIcon />
            </Checkbox>
            <Label className="text-sm/6 text-ink cursor-pointer" title={option.description}>{option.name}</Label>
          </Field>
        ))}
      </div>
    </>
  );
}

export function ArrayInput({ attrDef }: Props) {
  const fullName = attrDef.ns?.name ?? attrDef.name;

  const { value: values, commit: persist, flush } = useAttributeState<string[]>(attrDef, toArray, { debounceMs: 400 });
  const inputRefs = useRef<Array<HTMLTextAreaElement | null>>([]);
  const focusIndexRef = useRef<number | null>(null);

  useEffect(() => {
    if (focusIndexRef.current != null) {
      inputRefs.current[focusIndexRef.current]?.focus();
      focusIndexRef.current = null;
    }
  }, [values]);

  function handleChangeAt(index: number, event: ChangeEvent<HTMLTextAreaElement>) {
    const next = values.slice();
    next[index] = event.target.value;
    persist(next);
  }

  function handleRemoveAt(index: number) {
    const next = values.slice();
    next.splice(index, 1);
    persist(next);
  }

  function handleAdd() {
    focusIndexRef.current = values.length;
    persist([...values, '']);
  }

  return (
    <>
      <Label className={s.label}>
        {attributeLabel(attrDef)}
        <span className={s.labelActions}>
          <HelpTooltip name={fullName} description={attrDef?.description} />
          <button
            type="button"
            aria-label={t('Add another item')}
            title={t('Add another item')}
            onClick={handleAdd}
            className={s.labelAddBtn}
          >
            <i className={`${ICONS.plus} text-base`} />
          </button>
        </span>
      </Label>

      <div className={s.boxList}>
        {values.map((value, i) => (
          <div key={i} className={s.listRow}>
            <WrapInput
              ref={(el: HTMLTextAreaElement | null) => { inputRefs.current[i] = el; }}
              name={`${fullName}[${i}]`}
              value={value}
              onChange={(e) => handleChangeAt(i, e)}
              onBlur={flush}
              className={s.stateNameInput}
            />
            <button
              type="button"
              aria-label={t('Remove')}
              onClick={() => handleRemoveAt(i)}
              className={s.stateRemoveBtn}
            >
              <i className={`${ICONS.close} text-sm`} />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

type Line = ChecklistLine;

export function ChecklistInput({ attrDef }: { attrDef: AttributeSpec }) {
  const { value, commit, flush } = useAttributeState<string>(attrDef, (raw) => raw || '', { debounceMs: 400 });
  const name = attrDef.ns.name;
  const lines = parseChecklistLines(value);
  const inputRefs = useRef<Array<HTMLTextAreaElement | null>>([]);
  const focusIndexRef = useRef<number | null>(null);

  // Focus the item Enter or the add button minted, once it has rendered.
  useEffect(() => {
    if (focusIndexRef.current != null) {
      inputRefs.current[focusIndexRef.current]?.focus();
      focusIndexRef.current = null;
    }
  }, [value]);

  const update = (next: Line[]) => commit(serializeChecklistLines(next));
  const patch = (index: number, line: Line) => update(lines.map((l, i) => (i === index ? line : l)));

  const addItem = (after?: number) => {
    const item: Line = { kind: 'task', indent: '', bullet: '-', checked: false, text: '' };
    const at = after === undefined ? lines.length : after + 1;
    focusIndexRef.current = at;
    update([...lines.slice(0, at), item, ...lines.slice(at)]);
  };

  const onKeyDown = (index: number) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addItem(index);
    }
  };

  return (
    <>
      <Label className={s.label}>
        {attributeLabel(attrDef)}
        <span className={s.labelActions}>
          <HelpTooltip name={name} description={attrDef?.description} />
          <button
            type="button"
            aria-label={t('Add checklist item')}
            onClick={() => addItem()}
            className={s.labelAddBtn}
          >
            <i className={`${ICONS.plus} text-base`} />
          </button>
        </span>
      </Label>
      {lines.length > 0 && (
        <div className={s.boxList}>
          {lines.map((line, index) => (
            <div key={index} className={s.listRow}>
              {line.kind === 'task' ? (
                <input
                  type="checkbox"
                  checked={line.checked}
                  // A tick is one click, not a typing burst: it is written at once.
                  onChange={() => { patch(index, { ...line, checked: !line.checked }); flush(); }}
                  aria-label={`${line.checked ? 'Uncheck' : 'Check'} ${line.text || 'item'}`}
                  className="ml-2 my-auto shrink-0 accent-ink-secondary"
                />
              ) : (
                <span className="ml-2 my-auto shrink-0 text-ink-faint" aria-hidden="true">•</span>
              )}
              <WrapInput
                ref={(el: HTMLTextAreaElement | null) => { inputRefs.current[index] = el; }}
                aria-label={t('Checklist item {number}', { number: index + 1 })}
                value={line.text}
                placeholder={line.kind === 'task' ? t('Item...') : ''}
                onChange={(e: ChangeEvent<HTMLTextAreaElement>) => patch(index, { ...line, text: e.target.value })}
                onBlur={flush}
                onKeyDown={onKeyDown(index)}
                className={`${s.stateNameInput} ${line.kind === 'task' && line.checked ? 'line-through text-ink-muted' : ''}`}
              />
              <button
                type="button"
                aria-label={t('Remove checklist item {number}', { number: index + 1 })}
                onClick={() => update(lines.filter((_, i) => i !== index))}
                className={s.stateRemoveBtn}
              >
                <i className={`${ICONS.close} text-sm`} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export function EnumInput({ attrDef }: Props) {
  const { value, commit } = useAttributeState<string>(attrDef, (raw) => raw || '');
  const { catalog } = useInspectedModel().metamodel;
  const name = attrDef.ns.name;
  const literalValues = toOptions(catalog.enumOf(attrDef.type)?.literals);
  const allowsCustom = attrDef.meta?.allowCustom === true;
  const Picker = allowsCustom ? EditableEnumCombobox : PlainEnumSelect;

  return (
    <>
      <Label className={s.label}>
        {attributeLabel(attrDef)}
        <HelpTooltip name={name} description={attrDef?.description} wide={false} />
      </Label>
      <Picker
        name={name}
        ariaLabel={attributeLabel(attrDef)}
        value={value}
        literalValues={literalValues}
        onCommit={commit}
      />
    </>
  );
}

type SubProps = {
  name: string;
  ariaLabel: string;
  value: string;
  literalValues: Option[];
  onCommit: (next: string) => void;
};

function OptionLabel({ option }: { option: Option }) {
  if (!option.description) return <>{option.name}</>;
  return (
    <>
      {option.name}
      <span className={s.comboOptionHint}>{option.description}</span>
    </>
  );
}

export function PlainEnumSelect({ name, ariaLabel, value, literalValues, onCommit }: SubProps) {
  const currentLabel = literalValues.find((l) => l.value === value)?.name ?? value;
  return (
    <div className={s.selectWrapper}>
      <Listbox value={value} onChange={onCommit}>
        <ListboxButton name={name} aria-label={ariaLabel} className={s.listboxBtn}>
          {currentLabel}
        </ListboxButton>
        <span className={s.comboChevronIndicator} aria-hidden="true">
          <i className={s.comboChevronIcon}></i>
        </span>
        <ListboxOptions anchor="bottom start" className={s.listboxOptions}>
          {literalValues.map((l) => (
            <ListboxOption key={l.value} value={l.value} className={s.comboOption}>
              <OptionLabel option={l} />
            </ListboxOption>
          ))}
        </ListboxOptions>
      </Listbox>
    </div>
  );
}

function EditableEnumCombobox({ name, ariaLabel, value, literalValues, onCommit }: SubProps) {
  const [query, setQuery] = useState('');

  const labelByValue = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of literalValues) m.set(l.value, l.name);
    return m;
  }, [literalValues]);

  const filtered = useMemo(() => filterOptions(literalValues, query), [literalValues, query]);

  function displayValue(v: string | null) {
    if (v == null) return '';
    return labelByValue.get(v) ?? v;
  }

  function commitIfChanged(next: string) {
    if (next !== value) onCommit(next);
  }

  return (
    <div className={s.selectWrapper}>
      <Combobox
        value={value}
        onChange={(next) => {
          if (next != null) {
            setQuery('');
            commitIfChanged(next);
          }
        }}
        onClose={() => setQuery('')}
      >
        <ComboboxInput
          name={name}
          aria-label={ariaLabel}
          className={s.comboInput}
          displayValue={displayValue}
          onChange={(event) => setQuery(event.target.value)}
          onBlur={(event) => {
            setQuery('');
            commitIfChanged(resolveTyped(literalValues, event.target.value));
          }}
        />
        <ComboboxButton className={s.comboChevronBtn} aria-label={t('Show suggestions')}>
          <i className={s.comboChevronIcon} aria-hidden="true"></i>
        </ComboboxButton>
        <ComboboxOptions
          anchor="bottom start"
          className={s.comboOptions}
        >
          {filtered.map((l) => (
            <ComboboxOption key={l.value} value={l.value} className={s.comboOption}>
              <OptionLabel option={l} />
            </ComboboxOption>
          ))}
        </ComboboxOptions>
      </Combobox>
    </div>
  );
}
