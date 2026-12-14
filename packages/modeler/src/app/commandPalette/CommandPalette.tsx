import { Dialog, DialogPanel } from '@headlessui/react';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { useMode } from '@modeler/app/mode';
import { useDialogs } from '@modeler/app/Dialogs';
import { useModeler } from '@modeler/app/useModeler';
import { commandPalette as cp } from '@modeler/app/commandPalette/styles';
import { isKeyTaken } from '@modeler/app/composer/keys';
import { buildElementEntries, buildPaletteCommands } from '@modeler/app/commandPalette/menu';
import { useCommandContext, useCommandKeys } from '@modeler/app/commands/useCommands';
import { contributions } from '@modeler/app/features';
import { groupRows, paletteRows, searchCommands, targetsOf, type PaletteCommand, type PaletteRow } from '@modeler/app/commandPalette/types';
import { t } from '@modeler/app/i18n';

// Structural, so both React's synthetic events and raw window KeyboardEvents fit.
type KeyPress = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

function isBareKey(e: KeyPress, key: string): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
  return e.key.toLowerCase() === key.toLowerCase();
}

/** What the chrome may ask of the palette: open it, out of the composer, or close it. */
export type CommandPaletteHandle = { open: () => void; close: () => void };

type Props = {
  ref?: React.Ref<CommandPaletteHandle>;
};

export function CommandPalette({ ref }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  // The row the arrow keys stand on, and which of what it runs: its own command, or one of a family's choices.
  const [active, setActive] = useState({ row: 0, target: 0 });
  const modeler = useModeler();
  const mode = useMode(modeler);
  const { dialog } = useDialogs();
  const context = useCommandContext();

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // It opens out of the composer: from its prompt, by `/` as the prompt says, or by ⌘K.
  const open = () => {
    setQuery('');
    setActive({ row: 0, target: 0 });
    setIsOpen(true);
  };
  const close = useCallback(() => setIsOpen(false), []);

  useImperativeHandle(ref, () => ({ open, close }), [close]);

  const commands = useMemo(() => buildPaletteCommands(context), [context]);
  // The commands' keys run wherever the palette is: one closes it first.
  useCommandKeys(context, close);

  // The study's elements, read as the palette opens; they join the list once something is typed.
  const elements = useMemo(() => (isOpen && modeler ? buildElementEntries(modeler) : []), [isOpen, modeler]);
  // The selection's commands, the context pad's, first: the palette opened with something selected is about it. Only
  // while editing: a replay and a review leave the document read-only.
  const selection = useMemo(
    () => (isOpen && modeler && mode !== 'replay' && mode !== 'review' ? contributions('selectionCommands').flatMap((commands) => commands(modeler)) : []),
    [isOpen, modeler, mode],
  );

  // Unsearched, it lists what is at hand (the selection's, the study's), a family of commands on one row; the app
  // menu's own and the study's elements join once something is typed, and every command then has its own row.
  const searching = query.trim() !== '';
  const rows = useMemo(() => paletteRows([
    ...searchCommands(selection, query),
    ...searchCommands(searching ? commands : commands.filter((command) => !command.searchOnly), query),
    ...(searching ? searchCommands(elements, query) : []),
  ], !searching), [query, searching, selection, commands, elements]);

  const grouped = useMemo(() => groupRows(rows), [rows]);

  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const isCmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
      if (isCmdK) {
        e.preventDefault();
        if (isOpen) close();
        else open();
        return;
      }
      // `/` opens it where nothing else takes the key: not in a field being typed in, nor from inside a dialog or a
      // menu. Shift may be down, since some keyboards type the slash with it.
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.defaultPrevented && !isOpen && !dialog && !isKeyTaken(e.target)) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, dialog, close]);

  useEffect(() => {
    if (!listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-row-index="${active.row}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active.row]);

  const runCommand = (c: PaletteCommand) => {
    close();
    c.action();
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (query === '' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      const match = commands.find((c) => c.shortcut && isBareKey(e, c.shortcut));
      if (match) {
        e.preventDefault();
        runCommand(match);
        return;
      }
    }
    if (rows.length === 0) return;
    const targets = targetsOf(rows[active.row]);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(({ row }) => ({ row: (row + 1) % rows.length, target: 0 }));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(({ row }) => ({ row: (row - 1 + rows.length) % rows.length, target: 0 }));
    } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && targets.length > 1) {
      // Along a family's row, from one choice to the next. Such a row is listed only while nothing is typed, so the
      // keys are not the caret's.
      e.preventDefault();
      const step = e.key === 'ArrowRight' ? 1 : -1;
      setActive(({ row, target }) => ({ row, target: Math.min(targets.length - 1, Math.max(0, target + step)) }));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runCommand(targets[active.target]);
    }
  };

  /** A command's row: its glyph, its name, and its keys or what kind of thing it shows. */
  const renderCommand = (c: PaletteCommand, index: number) => {
    const st = cp.row;
    // The bare key the open palette takes, else the keys that run it from anywhere.
    const keys = c.shortcut ? [c.shortcut.toUpperCase()] : c.keys;
    return (
      <button
        key={c.id}
        type="button"
        data-row-index={index}
        data-command={c.id}
        className={`${st.item} ${index === active.row ? cp.itemActive : ''}`}
        onMouseEnter={() => setActive({ row: index, target: 0 })}
        onClick={() => runCommand(c)}
      >
        <i className={`${c.icon} ${st.icon}`}></i>
        <span className={st.label}>{c.label}</span>
        {keys
          ? <span className={cp.keys}>{keys.map((key) => <kbd key={key} className={cp.key}>{key}</kbd>)}</span>
          : c.hint && <span className={cp.itemHint}>{c.hint}</span>}
      </button>
    );
  };

  /** A family's row: its name, which runs its own command where it has one, then a chip for each of its choices. */
  const renderFamily = (row: PaletteRow, index: number) => {
    const { own } = row;
    const name = (
      <>
        <i className={`${row.icon} ${cp.row.icon}`}></i>
        <span>{row.label}</span>
      </>
    );
    return (
      <div key={row.key} data-row-index={index} data-family={row.key} className={`${cp.family} ${index === active.row ? cp.itemActive : ''}`}>
        {own ? (
          <button
            type="button"
            data-command={own.id}
            className={`${cp.familyName} ${cp.familyOwn}`}
            onMouseEnter={() => setActive({ row: index, target: 0 })}
            onClick={() => runCommand(own)}
          >
            {name}
          </button>
        ) : <span className={cp.familyName}>{name}</span>}
        <span className={cp.chips}>
          {row.choices.map((choice, at) => {
            const target = own ? at + 1 : at;
            return (
              <button
                key={choice.id}
                type="button"
                data-command={choice.id}
                aria-label={choice.label}
                title={choice.label}
                className={`${cp.chip} ${choice.shortcut ? cp.chipKeyed : ''} ${index === active.row && target === active.target ? cp.chipActive : ''}`}
                onMouseEnter={() => setActive({ row: index, target })}
                onClick={() => runCommand(choice)}
              >
                {choice.choice}
                {choice.shortcut && <kbd className={cp.key}>{choice.shortcut.toUpperCase()}</kbd>}
              </button>
            );
          })}
        </span>
      </div>
    );
  };

  const renderRow = (row: PaletteRow) => {
    const index = rows.indexOf(row);
    return row.choices.length === 0 && row.own ? renderCommand(row.own, index) : renderFamily(row, index);
  };

  return (
    <Dialog open={isOpen} onClose={close} className={cp.root}>
      <div className={cp.backdrop} aria-hidden="true" />
      <div className={cp.layout}>
        <DialogPanel transition className={cp.panel}>
          <div className={cp.searchRow}>
            <i className={cp.searchIcon}></i>
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive({ row: 0, target: 0 });
              }}
              onKeyDown={handleKeyDown}
              placeholder={t('Search commands and elements')}
              className={cp.searchInput}
              aria-label={t('Search commands')}
              data-testid="command-palette-search"
            />
          </div>
          <div ref={listRef} className={cp.list}>
            {rows.length === 0 ? (
              <div className={cp.empty}>{t('No matching commands.')}</div>
            ) : (
              grouped.map(([group, items]) => (
                <div key={group}>
                  <div className={cp.groupLabel}>{group}</div>
                  {items.map(renderRow)}
                </div>
              ))
            )}
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  );
}
