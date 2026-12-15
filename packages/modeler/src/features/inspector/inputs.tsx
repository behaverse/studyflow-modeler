import type { AttributeSpec } from '@core/notation';
import { Checkbox, Field, Label, Textarea } from '@headlessui/react';
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react';
import { attributeLabel, t } from '@modeler/app/i18n';
import { URLS } from '@modeler/app/constants';
import { PLACEHOLDER } from '@core/placeholder';
import { feelSyntaxError, namesAt } from '@core/expression/feel';
import { parseChecklistLines, serializeChecklistLines, type ChecklistLine } from '@core/document';
import { useModeler } from '@modeler/app/useModeler';
import { useAttributeState, useInspectedElement, useInspectedModel } from '@modeler/features/inspector/hooks';
import { readAttribute } from '@core/model/index';
import { resolveTyped, toggleLiteral, toOptions } from '@modeler/features/inspector/options';
import { Combo, ListPicker } from '@modeler/features/inspector/pickers';
import { AddButton, CheckIcon, HelpTooltip, ListRow, Reference } from '@modeler/features/inspector/widgets';
import { namesInScope } from '@modeler/features/inspector/stateProperties';
import { field as s } from '@modeler/features/inspector/styles';
import { WrapInput } from '@modeler/features/inspector/WrapInput';

type Props = { attrDef: AttributeSpec };

/** Every Studyflow expression is FEEL; the FEEL link turns red, with the reason, when the text is not. */
export function ExpressionRow({ name, placeholder, value, onCommit }: {
  name: string;
  placeholder?: string;
  value: string;
  onCommit: (next: string) => void;
}) {
  const element = useInspectedElement();
  const model = useInspectedModel();
  const [editing, setEditing] = useState(false);
  const error = value.trim() ? feelSyntaxError(value.replace(PLACEHOLDER, (_match, path: string) => path)) : undefined;
  const known = !editing && !error && element ? namesInScope(model, element) : undefined;
  const references = known ? namesAt(value).filter((at) => known.has(at.name)) : [];

  const drawn: ReactNode[] = [];
  let next = 0;
  for (const at of references) {
    const shown = known!.get(at.name)!;
    drawn.push(value.slice(next, at.from));
    drawn.push(
      <Reference key={at.from} name={value.slice(at.from, at.to)} id={shown.id} title={t('Go to {name}', { name: shown.label })} icon={false} focusable={false} />,
    );
    next = at.to;
  }
  drawn.push(value.slice(next));

  return (
    <>
      <div className={s.expressionField}>
        <Textarea
          invalid={Boolean(error)}
          name={name}
          rows={1}
          placeholder={placeholder}
          value={value}
          onFocus={() => setEditing(true)}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => onCommit(e.target.value.replace(/\s*\n\s*/g, ' '))}
          className={`${s.expressionInput} ${s.wrap} ${references.length > 0 ? s.expressionUnder : s.expressionText}`}
        />
        {references.length > 0 && <div className={s.expressionOver} aria-hidden="true">{drawn}</div>}
      </div>
      <a
        href={URLS.feel}
        target="_blank"
        rel="noreferrer"
        title={error ?? t('FEEL, the expression language of DMN, in every runtime: its reference')}
        className={`${s.expressionLanguage} ${error ? 'text-danger-600' : 'text-ink-faint'}`}
      >
        {t('FEEL')}</a>
    </>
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
    <>
      <Label className={s.label}>
        <HelpTooltip name={attributeName} description={attrDef?.description}>{attributeLabel(attrDef)}</HelpTooltip>
      </Label>
      <ExpressionRow
        name={attributeName}
        value={value}
        onCommit={(next) => {
          modeler.study.set({ id: String(element.id), attribute: attributeName, value: next });
        }}
      />
    </>
  );
}

function toArray(raw: any): string[] {
  if (Array.isArray(raw)) return raw.map((item) => (item == null ? '' : String(item)));
  if (raw == null || raw === '') return [];
  return [String(raw)];
}

export function EnumListInput({ attrDef }: Props) {
  const { value: values, commit } = useAttributeState<string[]>(attrDef, toArray);
  const { catalog } = useInspectedModel().metamodel;
  const name = attrDef.ns.name;
  const options = toOptions(catalog.enumOf(attrDef.type)?.literals);

  return (
    <>
      <Label className={s.label}>
        <HelpTooltip name={name} description={attrDef?.description} wide={false}>{attributeLabel(attrDef)}</HelpTooltip>
      </Label>
      <div className={s.checkList}>
        {options.map((option) => (
          <Field key={option.value} className={s.checkItem}>
            <Checkbox checked={values.includes(option.value)} onChange={() => commit(toggleLiteral(options, values, option.value))} className={s.checkbox}>
              <CheckIcon />
            </Checkbox>
            <Label className={s.checkItemLabel} title={option.description}>{option.name}</Label>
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
      <Label className={s.wideLabel}>
        <HelpTooltip name={fullName} description={attrDef?.description}>{attributeLabel(attrDef)}</HelpTooltip>
        <AddButton label={t('Add another item')} title={t('Add another item')} onClick={handleAdd} />
      </Label>

      <div className={s.boxList}>
        {values.map((value, i) => (
          <ListRow key={i} remove={t('Remove')} onRemove={() => handleRemoveAt(i)}>
            <WrapInput
              ref={(el: HTMLTextAreaElement | null) => { inputRefs.current[i] = el; }}
              name={`${fullName}[${i}]`}
              value={value}
              onChange={(e) => handleChangeAt(i, e)}
              onBlur={flush}
              className={s.stateNameInput}
            />
          </ListRow>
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
      <Label className={s.wideLabel}>
        <HelpTooltip name={name} description={attrDef?.description}>{attributeLabel(attrDef)}</HelpTooltip>
        <AddButton label={t('Add Checklist Item')} onClick={() => addItem()} />
      </Label>
      {lines.length > 0 && (
        <div className={s.boxList}>
          {lines.map((line, index) => (
            <ListRow key={index} remove={t('Remove checklist item {number}', { number: index + 1 })} onRemove={() => update(lines.filter((_, i) => i !== index))}>
              {line.kind === 'task' ? (
                <input
                  type="checkbox"
                  checked={line.checked}
                  // A tick is one click, not a typing burst: it is written at once.
                  onChange={() => { patch(index, { ...line, checked: !line.checked }); flush(); }}
                  aria-label={t(line.checked ? 'Uncheck {item}' : 'Check {item}', { item: line.text || t('item') })}
                  className="ml-1.5 my-auto shrink-0 accent-ink-secondary"
                />
              ) : (
                <span className="ml-1.5 my-auto shrink-0 text-ink-faint" aria-hidden="true">•</span>
              )}
              <WrapInput
                ref={(el: HTMLTextAreaElement | null) => { inputRefs.current[index] = el; }}
                aria-label={t('Checklist item {number}', { number: index + 1 })}
                value={line.text}
                placeholder={line.kind === 'task' ? t('Item') : ''}
                onChange={(e: ChangeEvent<HTMLTextAreaElement>) => patch(index, { ...line, text: e.target.value })}
                onBlur={flush}
                onKeyDown={onKeyDown(index)}
                className={`${s.stateNameInput} ${line.kind === 'task' && line.checked ? 'line-through text-ink-muted' : ''}`}
              />
            </ListRow>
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
  const options = toOptions(catalog.enumOf(attrDef.type)?.literals);
  const label = attributeLabel(attrDef);
  const commitIfChanged = (next: string) => { if (next !== value) commit(next); };

  return (
    <>
      <Label className={s.label}>
        <HelpTooltip name={name} description={attrDef?.description} wide={false}>{label}</HelpTooltip>
      </Label>
      {/* A schema that allows its own values takes typed text; a literal's label typed stores that literal. */}
      {attrDef.meta?.allowCustom === true ? (
        <Combo
          name={name}
          label={label}
          value={value}
          text={options.find((option) => option.value === value)?.name ?? value}
          options={options}
          onPick={commitIfChanged}
          onType={(text) => commitIfChanged(resolveTyped(options, text))}
        />
      ) : (
        <ListPicker name={name} label={label} value={value} options={options} onPick={commit} />
      )}
    </>
  );
}
