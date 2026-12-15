/** A plugin's elements join their kind's flyout and the Add panel, never the column, so it stays short however many are on. */

import { useEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type MouseEvent as ReactMouseEvent } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { useMetamodel } from '@modeler/app/editor/hooks';
import { addEntries, type AddEntry } from '@modeler/features/palette/catalog';
import { PALETTE_GROUPS } from '@modeler/features/palette/groups';
import { usePinned } from '@modeler/features/palette/pins';
import { usePaletteDrag, type PaletteDragHandlers } from '@modeler/features/palette/usePaletteDrag';
import { PaletteIcon } from '@modeler/features/palette/PaletteIcon';
import { Popup } from '@modeler/features/palette/flyouts';
import { palette } from '@modeler/features/palette/styles';
import { addMenu } from '@modeler/features/palette/popup/addMenu';
import { PopupMenu } from '@modeler/features/palette/popup/PopupMenu';
import type { PopupPosition } from '@modeler/features/palette/popupMenus';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** The +'s key among the flyouts', so one thing is open at a time. */
const ADD = 'add';

/** The context pad's glyph size, leaving room in the 28px tool for a kind's corner mark. */
const GLYPH = 18;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { title: string; ariaExpanded?: boolean };

function PaletteButton({ ariaExpanded, className = palette.toolButton, children, ...rest }: ButtonProps) {
  return (
    <button type="button" className={className} aria-expanded={ariaExpanded} {...rest}>
      {children}
    </button>
  );
}

function PinnedTool({ entry, handlers }: { entry: AddEntry; handlers: PaletteDragHandlers }) {
  return (
    <PaletteButton
      title={entry.plugin ? `${entry.label} (${entry.plugin.name})` : entry.label}
      className={`${palette.toolButton} touch-pan-y select-none`}
      onPointerDown={(e) => handlers.onPointerDown(entry, e)}
      onPointerMove={(e) => handlers.onPointerMove(entry, e)}
      onPointerUp={handlers.onPointerUp}
      onPointerLeave={handlers.onPointerUp}
      onPointerCancel={handlers.onPointerUp}
      onClick={(e) => handlers.onClick(entry, e)}
    >
      <PaletteIcon icon={entry.icon} size={GLYPH} />
    </PaletteButton>
  );
}

/** `.studyflow-palette` is the class the app's frame reads in each mode. */
export function PaletteColumn() {
  return <Palette className="md:flex studyflow-palette" />;
}

export function Palette({ className = '' }: { className?: string }) {
  const modeler = useModeler();
  // The open study's: turning a plugin on reads the study again on a metamodel with another catalog.
  const { catalog } = useMetamodel(modeler);
  const entries = useMemo(() => addEntries(catalog), [catalog]);
  const pinnedIds = usePinned();
  const pinned = useMemo(
    () => pinnedIds.flatMap((id) => entries.find((entry) => entry.id === id) ?? []),
    [pinnedIds, entries],
  );
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [pinnedGroup, setPinnedGroup] = useState<string | null>(null);
  const [addAnchor, setAddAnchor] = useState<PopupPosition | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const closeAll = () => {
    setPinnedGroup(null);
    setOpenGroup(null);
  };

  const dragHandlers = usePaletteDrag(modeler, closeAll);

  useEffect(() => {
    if (!openGroup && !pinnedGroup) return;
    const onDocClick = (e: globalThis.MouseEvent) => {
      if (!rootRef.current) return;
      if (!rootRef.current.contains(e.target as Node)) closeAll();
    };
    const onKey = (e: KeyboardEvent) => {
      // Esc closes the innermost thing open: the flyout, before the composer clears the selection.
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAll();
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [openGroup, pinnedGroup]);

  const flyoutHandlers = (key: string) => {
    const isOpen = openGroup === key;
    const isPinned = pinnedGroup === key;
    return {
      isOpen,
      onMouseEnter: () => { if (!pinnedGroup) setOpenGroup(key); },
      onMouseLeave: () => { if (!isPinned && openGroup === key) setOpenGroup(null); },
      onClick: (e: ReactMouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        if (isPinned) closeAll();
        else { setPinnedGroup(key); setOpenGroup(key); }
      },
    };
  };

  const addOpen = pinnedGroup === ADD;
  const toggleAdd = (e: ReactMouseEvent<HTMLButtonElement>) => {
    if (addOpen) {
      closeAll();
      return;
    }
    const column = rootRef.current!.getBoundingClientRect();
    const button = e.currentTarget.getBoundingClientRect();
    // 6 right of the column, as a flyout opens; its top level with the +'s, as a menu opens from its trigger.
    const x = Math.round(column.right + 6);
    const y = Math.round(button.top - 6);
    setAddAnchor({ x, y, cursor: { x, y: Math.round(button.top + button.height / 2) } });
    setPinnedGroup(ADD);
    setOpenGroup(ADD);
  };
  const addPanel = useMemo(
    () => (addOpen && addAnchor ? addMenu(modeler, { kind: 'pointer' }, pinnedIds, addAnchor) : null),
    [addOpen, addAnchor, modeler, pinnedIds],
  );

  return (
    <div
      className={`${palette.wrapper} ${className}`}
      data-testid="palette-root"
      data-covers="left"
      ref={rootRef}
    >
      {PALETTE_GROUPS.map((group) => {
        const { isOpen, onMouseEnter, onMouseLeave, onClick } = flyoutHandlers(group.label);
        return (
          <div
            key={group.label}
            className={palette.groupWithFlyout}
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
          >
            <PaletteButton title={group.label} ariaExpanded={isOpen} onClick={onClick}>
              <PaletteIcon icon={group.icon} size={GLYPH} />
              <span className={palette.groupMark} aria-hidden="true" />
            </PaletteButton>
            <Popup
              group={group}
              entries={entries.filter((entry) => entry.kind === group.label && !entry.template)}
              isOpen={isOpen}
              handlers={dragHandlers}
            />
          </div>
        );
      })}

      <div className={palette.separator} />

      {/* Moving onto a pin or the + closes a flyout the pointer opened on the way. */}
      <div className={palette.stack} onMouseEnter={() => { if (!pinnedGroup) setOpenGroup(null); }}>
        {pinned.map((entry) => <PinnedTool key={entry.id} entry={entry} handlers={dragHandlers} />)}
        <PaletteButton
          title={t('Add...')}
          className={palette.addButton}
          ariaExpanded={addOpen}
          onClick={toggleAdd}
          data-popup-toggle
        >
          <i className={ICONS.plus} style={{ fontSize: GLYPH }} aria-hidden="true" />
        </PaletteButton>
      </div>

      {addPanel && addAnchor && <PopupMenu anchor={addAnchor} menu={addPanel} onClose={closeAll} />}
    </div>
  );
}
