import { createElement } from 'react';
import type { ChangeEvent, ComponentType } from 'react';
import { Checkbox, Label, Textarea } from '@headlessui/react';
import { WIDGET_NAMES, type AttributeSpec, type WidgetName } from '@core/notation';
import { attributeLabel } from '@modeler/app/i18n';
import { ICONS } from '@modeler/app/icons';
import { executeCommand } from '@modeler/app/editor/bus';
import { ArrayInput, ChecklistInput, EnumInput, EnumListInput, ExpressionInput } from '@modeler/features/inspector/inputs';
import { CodeEditor, SchemaEditor } from '@modeler/features/inspector/editors';
import { CheckIcon, GoTo, HelpTooltip } from '@modeler/features/inspector/widgets';
import { WrapInput } from '@modeler/features/inspector/WrapInput';
import { useAttributeState, useInspectedElement, useInspectedModel } from '@modeler/features/inspector/hooks';
import { readAttribute } from '@core/model/index';
import type { Element } from '@core/model/index';
import type { AttributeOverride } from '@core/model/parameters';
import { resolvePlaceholdersIn } from '@core/model/state';
import { field as s } from '@modeler/features/inspector/styles';
import { t } from '@modeler/app/i18n';

const TYPING_DEBOUNCE_MS = 400;

function StringInput({ attrDef, isMarkdown }: { attrDef: AttributeSpec; isMarkdown?: boolean }) {
  const { value, commit, flush } = useAttributeState<string>(
    attrDef,
    (raw) => raw || '',
    { debounceMs: TYPING_DEBOUNCE_MS },
  );
  const name = attrDef.ns.name;
  // An element's id shows, to read and to copy: the study sets no id (`set` refuses it), so typing one would be lost.
  const fixed = attrDef.isId === true || name === 'bpmn:id';
  const element = useInspectedElement();
  const model = useInspectedModel();
  // `{count}` shows its run-state value under the input; the input itself keeps the placeholder.
  // `raw || ''` passes numbers through (an Integer attribute like `seed`), so guard the type.
  const resolved = typeof value === 'string' && value.includes('{')
    ? resolvePlaceholdersIn(model, value, element?.id ?? '')
    : value;

  function handleChange(e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    commit(e.target.value);
  }

  return (
    <>
      <Label className={isMarkdown ? s.wideLabel : s.label}>
        <HelpTooltip name={name} description={attrDef?.description}>
          {attributeLabel(attrDef)}
          {attrDef.meta?.unit && <span className={s.unit}>{attrDef.meta.unit}</span>}
        </HelpTooltip>
      </Label>
      {isMarkdown ? (
        <Textarea name={name} onChange={handleChange} onBlur={flush} value={value} rows={4} className={s.textArea} />
      ) : (
        <WrapInput name={name} onChange={handleChange} onBlur={flush} value={String(value ?? '')} className={fixed ? `${s.textInput} ${s.idInput}` : s.textInput} readOnly={fixed} />
      )}
      {resolved !== value && (
        <div className={`${s.note} truncate`} title={resolved}>→ {resolved}</div>
      )}
    </>
  );
}

function BooleanInput({ attrDef }: { attrDef: AttributeSpec }) {
  const { value, commit } = useAttributeState<boolean>(attrDef, (raw) => !!raw);
  const name = attrDef.ns.name;

  // The checkbox stands where a label does, its own label where a value does (`field.field`).
  return (
    <>
      <Checkbox checked={value} onChange={commit} className={s.checkbox}>
        <CheckIcon />
      </Checkbox>
      <Label className={s.checkLabel}>
        <HelpTooltip name={name} description={attrDef?.description} wide={false}>{attributeLabel(attrDef)}</HelpTooltip>
      </Label>
    </>
  );
}

/**
 * A text the study may go without: a plain field that reads None while it holds nothing, and a button at its end
 * that empties it in one press while it holds something. The study keeps no empty value, so an empty field is an absent
 * one.
 */
function OptionalStringInput({ attrDef }: { attrDef: AttributeSpec }) {
  const { value, commit, flush } = useAttributeState<string | undefined>(
    attrDef,
    (raw) => (raw == null || raw === '' ? undefined : String(raw)),
    { debounceMs: TYPING_DEBOUNCE_MS },
  );
  const name = attrDef.ns.name;
  const label = attributeLabel(attrDef);

  return (
    <>
      <Label className={s.label}>
        <HelpTooltip name={name} description={attrDef?.description}>{label}</HelpTooltip>
      </Label>
      <div className={s.clearable}>
        <WrapInput
          name={name}
          placeholder={t('None')}
          onChange={(e) => commit(e.target.value === '' ? undefined : e.target.value)}
          onBlur={flush}
          value={value ?? ''}
          className={`${s.textInput} ${value === undefined ? '' : s.clearableInput}`}
        />
        {value !== undefined && (
          <button
            type="button"
            className={s.clear}
            title={t('Clear')}
            aria-label={t('Clear {field}', { field: label })}
            onClick={() => {
              commit(undefined);
              flush();
            }}
          >
            <i className={ICONS.close} aria-hidden="true" />
          </button>
        )}
      </div>
    </>
  );
}

/**
 * An attribute a Parameters object sets: its value dashed, never edited here, and the link before its label to the
 * object that sets it. Two objects that set it are a conflict a run refuses, said under the value.
 */
export function OverriddenInput({ attrDef, override }: { attrDef: AttributeSpec; override: AttributeOverride }) {
  const { element, modeler } = useAttributeState<unknown>(attrDef, (raw) => raw);
  const model = useInspectedModel();
  const name = attrDef.ns.name;
  const shown = typeof override.value === 'string' ? override.value : JSON.stringify(override.value);
  const own = readAttribute(model, element, name);
  const nameOf = (from: Element) => String(from.name || from.id);
  const source = (from: Element) => (
    <button
      key={String(from.id)}
      type="button"
      className={s.overriddenSource}
      onClick={() => executeCommand(modeler, { type: 'GoToElement', id: String(from.id) })}
    >
      {nameOf(from)}
    </button>
  );
  const [first, ...others] = override.sources;
  const setBy = own != null && own !== '' && String(own) !== shown
    ? t("Set by {source}. This element's own value, {own}, is not used.", { source: nameOf(first), own: String(own) })
    : t('Set by {source}', { source: nameOf(first) });
  return (
    <>
      <Label className={s.label}>
        <GoTo id={String(first.id)} title={setBy} testId={`overridden-${attrDef.ns.localName}`} />
        <HelpTooltip name={name} description={attrDef?.description}>
          {attributeLabel(attrDef)}
          {attrDef.meta?.unit && <span className={s.unit}>{attrDef.meta.unit}</span>}
        </HelpTooltip>
      </Label>
      <WrapInput name={name} value={shown} readOnly disabled className={s.overriddenInput} />
      {others.length > 0 && (
        <div className={s.note}>
          {t('Set by {source} and {others}, which a run refuses ({attribute}).', {
            source: source(first),
            others: others.map(source),
            attribute: <code>{override.attribute}</code>,
          })}
        </div>
      )}
    </>
  );
}

const MarkdownStringInput = (inputProps: any) => <StringInput {...inputProps} isMarkdown />;

/** The inputs a schema names in `meta.widget`; keyed by core's `WidgetName` so the lists cannot drift. */
const INPUT_BY_WIDGET: Record<WidgetName, ComponentType<{ attrDef: AttributeSpec }>> = {
  'csvw-table': SchemaEditor,
  'code': CodeEditor,
  'markdown': MarkdownStringInput,
  'checklist': ChecklistInput,
};

function namedInput(name: string | undefined) {
  return name && (WIDGET_NAMES as readonly string[]).includes(name)
    ? INPUT_BY_WIDGET[name as WidgetName]
    : undefined;
}

/**
 * The editor for one attribute, chosen by {@link pickInput}.
 *
 * The picker itself stays private: a `.tsx` module that exports anything but
 * components loses React Fast Refresh for the whole file, and this one is nothing but
 * editors.
 */
export function AttributeInput({ attrDef }: { attrDef: AttributeSpec }) {
  // `createElement` rather than a capitalized local: react-hooks would read the latter
  // as a component defined during render.
  return createElement(pickInput(attrDef), { attrDef });
}

function pickInput(attrDef: AttributeSpec) {
  if (attrDef.meta?.expression) return ExpressionInput;

  const named = namedInput(attrDef.meta?.widget);
  if (named) return named;

  const declaredType = attrDef.type || 'String';
  const isStringList = attrDef.isMany === true
    && (declaredType === 'String' || declaredType.endsWith(':MarkdownString'));
  const isNullableString = attrDef.meta?.nullable === true && declaredType === 'String';

  if (isNullableString) return OptionalStringInput;
  if (isStringList) return ArrayInput;
  if (attrDef.isEnum && attrDef.isMany) return EnumListInput;
  if (attrDef.isEnum) return EnumInput;
  if (declaredType === 'Boolean') return BooleanInput;

  return namedInput(attrDef.typeWidget) ?? StringInput;
}
