import { Combobox, ComboboxButton, ComboboxInput, ComboboxOption, ComboboxOptions, Listbox, ListboxButton, ListboxOption, ListboxOptions } from '@headlessui/react';
import { useState } from 'react';
import { t } from '@modeler/app/i18n';
import { filterOptions, type Option } from '@modeler/features/inspector/options';
import { field as s } from '@modeler/features/inspector/styles';

function OptionLabel({ option }: { option: Option }) {
  return (
    <>
      {option.name}{option.aside && ` ${option.aside}`}
      {option.description && <span className={s.comboOptionHint}>{option.description}</span>}
    </>
  );
}

export function ListPicker({ name, label, value, options, onPick, testId }: {
  name?: string;
  label: string;
  value: string;
  options: Option[];
  onPick: (value: string) => void;
  testId?: string;
}) {
  return (
    <div className={s.selectWrapper}>
      <Listbox value={value} onChange={onPick}>
        <ListboxButton name={name} data-testid={testId} aria-label={label} className={s.listboxBtn}>
          {options.find((option) => option.value === value)?.name ?? value}
        </ListboxButton>
        <span className={s.comboChevronIndicator} aria-hidden="true">
          <i className={s.comboChevronIcon}></i>
        </span>
        <ListboxOptions anchor="bottom start" className={s.listboxOptions}>
          {options.map((option) => (
            <ListboxOption key={option.value} value={option.value} className={s.comboOption}>
              <OptionLabel option={option} />
            </ListboxOption>
          ))}
        </ListboxOptions>
      </Listbox>
    </div>
  );
}

/** A field's own row (`field`), or a cell beside a name in a list's row (`cell`), or that cell across its row (`wide`). */
const LOOKS = {
  field: { box: s.selectWrapper, input: s.comboInput, button: s.comboChevronBtn, icon: s.comboChevronIcon, list: s.comboOptions, option: s.comboOption, none: '', anchor: 'bottom start' },
  cell: { box: s.stateTypeField, input: s.stateTypeInput, button: s.stateTypeChevronBtn, icon: s.stateTypeChevron, list: s.stateTypeOptions, option: s.stateTypeOption, none: s.stateTypeUntyped, anchor: 'bottom end' },
  wide: { box: s.stateSuggestWide, input: s.stateTypeInput, button: s.stateTypeChevronBtn, icon: s.stateTypeChevron, list: s.stateTypeOptions, option: s.stateTypeOption, none: s.stateTypeUntyped, anchor: 'bottom end' },
} as const;

/** A pick goes to `onPick` ('' for `none`); text left in the field goes to `onType` on blur, and on Enter with `enter`. */
export function Combo({ label, value, text, options, onPick, onType, none, offerTyped, enter, look = 'field', chevron = t('Show Suggestions'), name, testId, placeholder }: {
  label: string;
  value: string;
  /** What the field shows while nothing is typed. */
  text: string;
  options: Option[];
  onPick: (value: string) => void;
  onType: (text: string) => void;
  /** The empty option's label, offered while nothing is typed. */
  none?: string;
  /** Offers "Use" the text typed while it names no option. */
  offerTyped?: boolean;
  enter?: boolean;
  look?: keyof typeof LOOKS;
  chevron?: string;
  name?: string;
  testId?: string;
  placeholder?: string;
}) {
  const [query, setQuery] = useState('');
  const l = LOOKS[look];
  const typed = query.trim();
  const shown = filterOptions(options, query);
  const isNew = offerTyped && !!typed && !options.some((option) => option.name.toLowerCase() === typed.toLowerCase());
  const leave = (left: string) => {
    setQuery('');
    onType(left);
  };

  return (
    <div className={l.box}>
      <Combobox
        immediate={look !== 'field'}
        value={value}
        onChange={(next: string | null) => {
          if (next === null) return;
          setQuery('');
          onPick(next);
        }}
        onClose={() => setQuery('')}
      >
        <ComboboxInput
          name={name}
          data-testid={testId}
          aria-label={label}
          placeholder={placeholder}
          title={look === 'field' ? undefined : value}
          className={l.input}
          displayValue={() => text}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={enter ? (event) => { if (event.key === 'Enter') leave(event.currentTarget.value); } : undefined}
          onBlur={(event) => leave(event.target.value)}
        />
        <ComboboxButton className={l.button} aria-label={chevron}>
          <i className={l.icon} aria-hidden="true" />
        </ComboboxButton>
        <ComboboxOptions anchor={l.anchor} className={l.list}>
          {isNew && (
            <ComboboxOption value={typed} className={l.option}>
              <span className={s.stateTypeNew}>{t('Use')}</span>{' '}{typed}
            </ComboboxOption>
          )}
          {none !== undefined && !typed && (
            <ComboboxOption value="" className={l.option}>
              <span className={l.none}>{none}</span>
            </ComboboxOption>
          )}
          {shown.map((option) => (
            <ComboboxOption key={option.value} value={option.value} title={look === 'field' ? undefined : option.name} className={l.option}>
              <OptionLabel option={option} />
            </ComboboxOption>
          ))}
        </ComboboxOptions>
      </Combobox>
    </div>
  );
}
