import type { SelectHTMLAttributes } from 'react';
import { ICONS } from '@modeler/app/icons';
import { textField } from '@modeler/app/ui/styles';

/** A native select with the app's chevron; `box` sizes it. */
export function Select({ box = 'relative', className, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { box?: string }) {
  return (
    <div className={box}>
      <select {...props} className={className ? `${className} ${textField.select}` : textField.select} />
      <i className={`${ICONS.caretDown} ${textField.chevron}`} aria-hidden="true" />
    </div>
  );
}
