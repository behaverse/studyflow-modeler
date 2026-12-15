import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModeler } from '@modeler/app/useModeler';
import { goToElement } from '@modeler/app/shape/goToElement';
import { ICONS } from '@modeler/app/icons';
import { field as s } from '@modeler/features/inspector/styles';

const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 4;
/** Long enough that a pointer crossing the labels on its way to a value opens nothing. */
const SHOW_DELAY_MS = 400;
const HIDE_DELAY_MS = 150;

/** A field's help lives on its label, so nothing takes room between the label and its value. */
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

export function AddButton({ label, onClick, title, testId }: { label: string; onClick: () => void; title?: string; testId?: string }) {
  return (
    <button type="button" data-testid={testId} aria-label={label} title={title} onClick={onClick} className={s.labelAddBtn}>
      <i className={`${ICONS.plus} text-base`} />
    </button>
  );
}

export function ListRow({ remove, onRemove, className = s.listRow, children }: {
  remove: string;
  onRemove: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      {children}
      <button type="button" aria-label={remove} onClick={onRemove} className={s.stateRemoveBtn}>
        <i className={`${ICONS.close} text-sm`} />
      </button>
    </div>
  );
}

/** Shows the element a field refers to, on its own plane; its tooltip names it, so the field needs no sentence under it. */
export function GoTo({ id, title, testId }: { id: string; title: string; testId?: string }) {
  const goTo = useGoTo(id);
  return (
    <button type="button" className={s.goTo} title={title} aria-label={title} data-testid={testId} onClick={goTo}>
      <i className={ICONS.wired} aria-hidden="true" />
    </button>
  );
}

/** A pill for a name a binding or formula reads; over a formula's text it takes no focus, the text being the field. */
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

function useGoTo(id: string) {
  const modeler = useModeler();
  return (event: MouseEvent) => {
    // Inside a label, the click would focus the label's field as well; over a formula, the formula.
    event.preventDefault();
    event.stopPropagation();
    goToElement(modeler, id);
  };
}

export function CheckIcon() {
  return (
    <svg className={s.checkboxIcon} viewBox="0 0 14 14" fill="none">
      <path d="M3 8L6 11L11 3.5" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
