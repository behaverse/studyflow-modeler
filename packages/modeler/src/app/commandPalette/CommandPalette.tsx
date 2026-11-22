import { Dialog, DialogPanel } from '@headlessui/react';
import {
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { ModeContext } from '@modeler/app/contexts';
import { useDialogs } from '@modeler/app/Dialogs';
import { isTyping } from '@modeler/app/keys';
import { useModeler } from '@modeler/app/useModeler';
import { commandPalette as cp } from '@modeler/app/commandPalette/styles';
import { isKeyTaken } from '@modeler/app/composer/keys';
import { buildElementEntries, buildPaletteCommands } from '@modeler/app/commandPalette/menu';
import { useCommandContext, useCommandKeys } from '@modeler/app/commands/useCommands';
import { selectionCommands } from '@modeler/features/contextPad/actions';
import { groupCommands, searchCommands, type PaletteCommand } from '@modeler/app/commandPalette/types';
import { openView } from '@modeler/app/views/store';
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
  const [activeIndex, setActiveIndex] = useState(0);
  const modeler = useModeler();
  const { mode } = useContext(ModeContext);
  const { dialog } = useDialogs();
  const context = useCommandContext();

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // It opens out of the composer: from its prompt, by `/` as the prompt says, or by ⌘K.
  const open = () => {
    setQuery('');
    setActiveIndex(0);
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
    () => (isOpen && modeler && mode !== 'replay' && mode !== 'review' ? selectionCommands(modeler) : []),
    [isOpen, modeler, mode],
  );

  // Unsearched, it lists what is at hand (the selection's, the study's); the app menu's own and the study's elements
  // join once something is typed.
  const filtered = useMemo(() => {
    const searching = query.trim() !== '';
    return [
      ...searchCommands(selection, query),
      ...searchCommands(searching ? commands : commands.filter((command) => !command.searchOnly), query),
      ...(searching ? searchCommands(elements, query) : []),
    ];
  }, [query, selection, commands, elements]);

  const grouped = useMemo(() => groupCommands(filtered), [filtered]);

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
        return;
      }
      // `p` on a selected element opens its provenance alone, in the views dialog.
      if (isBareKey(e, 'p') && !isOpen && !dialog && !isTyping(e.target)) {
        const selected = modeler.canvas.selection;
        // A caption stands for what it captions.
        const record = selected.length === 1 ? modeler.study.get(selected[0]) : undefined;
        const scopeId = record?.kind === 'label' ? record.owner : record?.id;
        if (!scopeId) return;
        e.preventDefault();
        openView('provenance', scopeId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modeler, isOpen, dialog, close]);

  useEffect(() => {
    if (!listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-cmd-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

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
    if (filtered.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runCommand(filtered[activeIndex]);
    }
  };

  const renderItem = (c: PaletteCommand) => {
    const st = cp.row;
    const flatIndex = filtered.indexOf(c);
    const active = flatIndex === activeIndex;
    const hint = c.shortcut?.toUpperCase() ?? c.hint;
    return (
      <button
        key={c.id}
        type="button"
        data-cmd-index={flatIndex}
        data-command={c.id}
        className={`${st.item} ${active ? cp.itemActive : ''}`}
        onMouseEnter={() => setActiveIndex(flatIndex)}
        onClick={() => runCommand(c)}
      >
        <i className={`${c.icon} ${st.icon}`}></i>
        <span className={st.label}>{c.label}</span>
        {hint && <span className={`${cp.itemHint} ${st.hint}`}>{hint}</span>}
      </button>
    );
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
                setActiveIndex(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder={t('Search commands and elements...')}
              className={cp.searchInput}
              aria-label={t('Search commands')}
              data-testid="command-palette-search"
            />
          </div>
          <div ref={listRef} className={cp.list}>
            {filtered.length === 0 ? (
              <div className={cp.empty}>{t('No matching commands.')}</div>
            ) : (
              grouped.map(([group, items]) => (
                <div key={group}>
                  <div className={cp.groupLabel}>{group}</div>
                  {items.map(renderItem)}
                </div>
              ))
            )}
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  );
}
