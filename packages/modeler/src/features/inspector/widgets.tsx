import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModeler } from '@modeler/app/useModeler';
import { executeCommand } from '@modeler/app/editor/bus';
import { ICONS } from '@modeler/app/icons';
import { field as s } from '@modeler/features/inspector/styles';

const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 4;
/** Long enough that a pointer crossing the labels on its way to a value opens nothing. */
const SHOW_DELAY_MS = 400;
const HIDE_DELAY_MS = 150;

/**
 * A label's text, which shows its attribute's name and description while the pointer rests on it: a field's help is
 * on its label, so nothing takes room between the label and its value.
 */
export function HelpTooltip({
  name,
  description,
  wide = true,
  testId,
  children,
}: {
  name: string;
  description?: string;
  wide?: boolean;
  testId?: string;
  /** The label's text. */
  children: ReactNode;
}) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<CSSProperties>();

  // Portaled to <body> and placed by its anchor's rectangle: above the label, from its start.
  useLayoutEffect(() => {
    if (!open) return;
    const anchor = anchorRef.current?.getBoundingClientRect();
    const tip = tipRef.current?.getBoundingClientRect();
    if (!anchor || !tip) return;

    let top = anchor.top - tip.height - ANCHOR_GAP;
    if (top < VIEWPORT_MARGIN) top = anchor.bottom + ANCHOR_GAP;
    top = Math.min(top, window.innerHeight - tip.height - VIEWPORT_MARGIN);

    const left = Math.max(VIEWPORT_MARGIN, Math.min(anchor.left, window.innerWidth - tip.width - VIEWPORT_MARGIN));

    setPosition({ top, left });
  }, [open]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const showSoon = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), SHOW_DELAY_MS);
  };

  /** The pointer reached the bubble: it stays. */
  const keep = () => clearTimeout(timer.current);

  const hideSoon = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setOpen(false);
      setPosition(undefined);
    }, HIDE_DELAY_MS);
  };

  return (
    <span
      className={s.helpAnchor}
      ref={anchorRef}
      data-testid={testId}
      onMouseEnter={showSoon}
      onMouseLeave={hideSoon}
    >
      {children}
      {open && createPortal(
        <div
          ref={tipRef}
          data-testid={testId ? `${testId}-bubble` : undefined}
          style={position ?? { visibility: 'hidden' }}
          className={wide ? s.helpTooltipWide : s.helpTooltip}
          onMouseEnter={keep}
          onMouseLeave={hideSoon}
        >
          <pre className={s.helpTooltipName}>{name}</pre>
          {description}
        </div>,
        document.body,
      )}
    </span>
  );
}

/**
 * A link to the element a field refers to (the Parameters that set its value, the pool that takes the step, the data
 * it reads), before the field's label or at the start of its row: one click shows that element, on its own plane.
 * What it refers to is its tooltip, so the field needs no sentence under it.
 */
export function GoTo({ id, title, testId }: { id: string; title: string; testId?: string }) {
  const goTo = useGoTo(id);
  return (
    <button type="button" className={s.goTo} title={title} aria-label={title} data-testid={testId} onClick={goTo}>
      <i className={ICONS.wired} aria-hidden="true" />
    </button>
  );
}

/**
 * A name a binding or a formula reads, drawn as the reference it is: a pill with its name, one click from what it
 * names, which its tooltip says. Over a formula's text it takes no focus, the text under it being the field.
 */
export function Reference({ name, id, title, icon = true, focusable = true }: {
  name: string;
  id: string;
  title: string;
  icon?: boolean;
  focusable?: boolean;
}) {
  const goTo = useGoTo(id);
  return (
    <button type="button" className={s.reference} title={title} tabIndex={focusable ? undefined : -1} onClick={goTo}>
      {icon && <i className={`${ICONS.wired} ${s.referenceIcon}`} aria-hidden="true" />}
      <span className={s.referenceName}>{name}</span>
    </button>
  );
}

/** A click that shows the element `id`, on its own plane. */
function useGoTo(id: string) {
  const modeler = useModeler();
  return (event: MouseEvent) => {
    // Inside a label, the click would focus the label's field as well; over a formula, the formula.
    event.preventDefault();
    event.stopPropagation();
    void executeCommand(modeler, { type: 'GoToElement', id });
  };
}

export function CheckIcon() {
  return (
    <svg className={s.checkboxIcon} viewBox="0 0 14 14" fill="none">
      <path d="M3 8L6 11L11 3.5" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
