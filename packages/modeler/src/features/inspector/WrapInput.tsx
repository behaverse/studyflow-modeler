/** A one-line value in a box that grows as its text wraps; Enter and a pasted line break never break the line. */

import type { ChangeEvent, FocusEvent, KeyboardEvent, Ref } from 'react';
import { Textarea } from '@headlessui/react';
import { field as s } from '@modeler/features/inspector/styles';

type Props = {
  value: string;
  /** The box's look; the wrapping is added to it. */
  className: string;
  name?: string;
  placeholder?: string;
  'aria-label'?: string;
  readOnly?: boolean;
  disabled?: boolean;
  ref?: Ref<HTMLTextAreaElement>;
  onChange?: (event: ChangeEvent<HTMLTextAreaElement>) => void;
  onBlur?: (event: FocusEvent<HTMLTextAreaElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
};

export function WrapInput({ className, onChange, onKeyDown, ...rest }: Props) {
  return (
    <Textarea
      {...rest}
      rows={1}
      className={`${className} ${s.wrap}`}
      onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === 'Enter') event.preventDefault();
        onKeyDown?.(event);
      }}
      onChange={(event: ChangeEvent<HTMLTextAreaElement>) => {
        const line = event.target.value.replace(/\s*[\r\n]+\s*/g, ' ');
        if (line !== event.target.value) event.target.value = line;
        onChange?.(event);
      }}
    />
  );
}
