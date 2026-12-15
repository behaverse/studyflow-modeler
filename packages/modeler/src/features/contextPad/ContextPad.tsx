/** An append's hover ghost and its click place the shape the same way, so the click lands where the hover showed it. */

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { contextPadEntries, padGroups, PAD_GROUP_TITLES, type ContextPadAppend, type ContextPadEntry } from '@modeler/features/contextPad/entries';
import { actionableSelection, padContext, applyPadEntry } from '@modeler/features/contextPad/actions';
import { newShape } from '@modeler/app/shape/add';
import { contextPad as s } from '@modeler/features/contextPad/styles';
import { useIsSimulating } from '@modeler/app/simulation/useIsSimulating';
import { InlineInspector, useInspectorShown } from '@modeler/features/inspector/index.ts';
import { useShownCanvasView } from '@modeler/app/canvasView';
import { useMode } from '@modeler/app/mode';
import type { ElementRecord } from '@canvas/index.ts';
import { t } from '@modeler/app/i18n';

/** The offsets from the pointer a native `title` bubble uses. */
const TOOLTIP_GAP = 4;
const TOOLTIP_DROP = 18;

/** A native `title` bubble's beat, which also lets the hover ghost show before the caption would cover it. */
const TOOLTIP_DELAY = 700;

export function ContextPadPanel() {
  const mode = useMode(useModeler());
  const canvasView = useShownCanvasView();
  return mode !== 'replay' && mode !== 'review' && !canvasView ? <ContextPad /> : null;
}

export function ContextPad() {
  const modeler = useModeler();
  const isSimulating = useIsSimulating(modeler);
  const [ids, setIds] = useState<readonly string[]>([]);
  const [tooltip, setTooltip] = useState<{ text: string; x: number; y: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const tooltipTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    // A fresh array every sync: a mutation that keeps the selection (toggling a
    // flow's default) must still recompute the entries.
    const sync = (): void => setIds([...modeler.canvas.selection]);
    sync();
    const stops = [modeler.canvas.on('select', sync), modeler.canvas.on('scope', sync), modeler.study.on('change', sync)];
    return () => stops.forEach((stop) => stop());
  }, [modeler]);

  const records = useMemo<ElementRecord[]>(() => actionableSelection(modeler, ids), [modeler, ids]);
  const element = records.length === 1 ? records[0] : undefined;
  const visible = !isSimulating && records.length > 0;
  // With the inspector closed, one shape's pad holds the inline inspector, under the shape rather than beside the next step.
  const inline = !useInspectorShown() && element?.kind === 'node';

  const clearPreview = useCallback(() => {
    modeler.canvas.clearAppendPreview();
    clearTimeout(tooltipTimer.current);
    setTooltip(null);
  }, [modeler]);

  const armTooltip = useCallback((text: string, x: number, y: number) => {
    clearTimeout(tooltipTimer.current);
    tooltipTimer.current = setTimeout(() => setTooltip({ text, x, y }), TOOLTIP_DELAY);
  }, []);

  useEffect(() => () => clearTimeout(tooltipTimer.current), []);

  useEffect(() => clearPreview, [clearPreview, ids]);


  const entries = useMemo<ContextPadEntry[]>(
    () => (visible ? contextPadEntries(padContext(modeler, records)) : []),
    [modeler, visible, records],
  );

  /* Anchored afresh whenever its size changes, so a pad or a card of another size stays inside the view. */
  useEffect(() => {
    const node = ref.current;
    if (!visible || !node) return;
    const place = () => modeler.canvas.anchor(node, ids, inline ? 'below' : 'right');
    place();
    const resized = new ResizeObserver(place);
    resized.observe(node);
    return () => {
      resized.disconnect();
      modeler.canvas.anchor(node, null);
    };
  }, [modeler, visible, ids, entries, inline]);

  const preview = useCallback((append: ContextPadAppend | undefined) => {
    // An entry that appends nothing still ends the last ghost, for a pointer that jumps entries without crossing the gap.
    if (!append || !element || element.kind === 'label') {
      modeler.canvas.clearAppendPreview();
      return;
    }
    modeler.canvas.previewAppend(element.id, newShape(append));
  }, [modeler, element]);

  const run = useCallback((entry: ContextPadEntry) => {
    clearPreview();
    // A menu opens right of the pad, level with its top.
    const rect = ref.current?.getBoundingClientRect();
    applyPadEntry(modeler, entry, records, rect && { x: Math.round(rect.right + 6), y: Math.round(rect.top) });
  }, [modeler, records, clearPreview]);

  /** The connect entry is dragged out of the pad, so it acts on press, not on click. */
  const startConnect = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    clearPreview();
    if (!element) return;
    const native = (event as unknown as { nativeEvent?: MouseEvent }).nativeEvent
      ?? (event as unknown as MouseEvent);
    modeler.canvas.startConnect(element.id, native);
  }, [modeler, element, clearPreview]);

  if (!visible || entries.length === 0) return null;

  return (
    <>
      <div
        ref={ref}
        className={inline ? s.inline : s.root}
        style={{ visibility: 'hidden' }}
        data-testid="context-pad"
        {...(inline ? {} : { role: 'toolbar', 'aria-label': t('Selected element actions') })}
        onMouseLeave={clearPreview}
      >
        <div className={inline ? s.inlineActions : 'contents'} {...(inline ? { role: 'toolbar', 'aria-label': t('Selected element actions') } : {})}>
        {padGroups(entries).map(({ group, entries: members }, at) => (
          <Fragment key={group}>
          {inline && at > 0 && <span className={s.rule} aria-hidden="true" />}
          <div className={inline ? s.group : 'contents'} role="group" aria-label={PAD_GROUP_TITLES[group]}>
          {members.map((entry) => {
          const { title } = entry;
          return (
            <button
              key={entry.action}
              type="button"
              className={`${s.entry}${entry.action === 'connect' ? ` ${s.entryDraggable}` : ''}${entry.action === 'delete' ? ` ${s.entryDanger}` : ''}`}
              aria-label={title}
              data-action={entry.action}
              data-testid={`context-pad-${entry.action}`}
              onMouseEnter={(event) => {
                /* Down-and-right of the pointer, as a native `title` bubble sits; anchored to the entry, it would cover the hover ghost. */
                armTooltip(
                  title,
                  Math.round(event.clientX + TOOLTIP_GAP),
                  Math.round(event.clientY + TOOLTIP_DROP),
                );
                preview(entry.append);
              }}
              onMouseLeave={clearPreview}
              {...(entry.action === 'connect'
                ? { onPointerDown: startConnect }
                : { onClick: () => run(entry) })}
            >
              <span className={`${entry.icon} ${s.entryIcon}`} aria-hidden="true" />
            </button>
          );
          })}
          </div>
          </Fragment>
        ))}
        </div>
        {inline && <div className={s.inlineBody}><InlineInspector id={element.id} /></div>}
      </div>
      {tooltip && (
        <div
          className={s.tooltip}
          style={{ left: tooltip.x, top: tooltip.y }}
          role="tooltip"
          data-testid="context-pad-tooltip"
        >
          {tooltip.text}
        </div>
      )}
    </>
  );
}
