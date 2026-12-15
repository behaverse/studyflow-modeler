import type { ReactNode } from 'react';
import { choice } from '@modeler/app/ui/styles';

/** How a reader hears the set: tabs over a panel, a radio group, or buttons that stay pressed. */
const ROLES = {
  tabs: { group: 'tablist', item: 'tab', state: 'aria-selected' },
  radios: { group: 'radiogroup', item: 'radio', state: 'aria-checked' },
  toggles: { group: 'group', item: undefined, state: 'aria-pressed' },
} as const;

export type Choice<T> = { id: T; label: ReactNode; title?: string; testId?: string };

/** On a track unless `className` lays them out otherwise. */
export function Choices<T>({ role, label, options, value, onPick, className = choice.track, itemClassName }: {
  role: keyof typeof ROLES;
  label: string;
  options: readonly Choice<T>[];
  /** The chosen one's id; `null` for none. */
  value: T | null;
  onPick: (id: T) => void;
  className?: string;
  itemClassName?: string;
}) {
  const aria = ROLES[role];
  return (
    <div className={className} role={aria.group} aria-label={label}>
      {options.map((option) => {
        const on = option.id === value;
        return (
          <button
            key={String(option.id ?? '')}
            type="button"
            role={aria.item}
            {...{ [aria.state]: on }}
            title={option.title}
            data-testid={option.testId}
            className={[choice.base, itemClassName, on ? choice.selected : choice.idle].filter(Boolean).join(' ')}
            onClick={() => onPick(option.id)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
