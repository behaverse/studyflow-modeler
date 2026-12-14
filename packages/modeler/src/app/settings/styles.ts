import { button, focusRing, idText, radius, space, surface, textField } from '@modeler/app/ui/styles';
import { ICONS } from '@modeler/app/icons';

export const settingsView = {
  // Inside the shared Modal frame; the sidebar and content share the panel's height.
  body: 'flex flex-col sm:flex-row flex-1 min-h-[60vh] -mx-4 sm:-mx-6 -mb-4 sm:-mb-6 border-t border-line',

  // On the sheet's own paper, so the sheet's round corner shows under it. Its foot (Advanced, then what the app is)
  // stands at its bottom, or at its end while it is a row.
  sidebar: `shrink-0 flex flex-row sm:flex-col gap-0.5
            overflow-x-auto sm:overflow-y-auto
            border-b sm:border-b-0 sm:border-r border-line
            w-full sm:w-48 md:w-60
            ${space.list}`,
  sidebarList: 'flex flex-row gap-0.5 sm:flex-col',
  sidebarFoot: 'flex flex-row items-center gap-0.5 ms-auto sm:flex-col sm:items-stretch sm:ms-0 sm:mt-auto',
  sidebarItem: `flex items-center text-left h-8 px-2.5 ${radius.button}
                text-sm font-medium text-ink-secondary
                whitespace-nowrap sm:whitespace-normal sm:w-full
                hover:bg-hovered hover:text-ink-strong active:bg-pressed
                transition-colors cursor-pointer`,
  sidebarItemActive: 'bg-pressed text-ink-strong',
  /** What the app is: its version, then a glyph a link, in the sidebar's quietest ink. */
  about: 'flex items-center gap-0.5 h-8 ps-2.5 pe-1 text-ink-faint',
  version: 'flex-1 whitespace-nowrap text-[0.6875rem] tabular-nums',
  aboutLink: `inline-flex items-center justify-center size-6 shrink-0 ${radius.button} text-base
              hover:text-ink-strong hover:bg-hovered transition-colors`,

  content: 'flex-1 overflow-y-auto px-4 sm:px-6',
  // The vertical padding is the column's, not the scroller's, so a `sticky top-0` child sticks flush to the top.
  contentInner: 'mx-auto max-w-3xl py-4 sm:py-6 space-y-6',

  sectionTitle: `text-base font-semibold tracking-tight text-ink`,
  sectionDescription: `text-sm text-ink-muted mt-1`,

  row: 'flex items-start justify-between gap-6 py-4 border-b border-line last:border-b-0',
  rowText: 'flex-1 min-w-0',
  rowLabel: `text-sm font-medium text-ink`,
  rowHelp: `text-xs text-ink-muted mt-0.5 leading-relaxed`,
  rowControl: 'shrink-0 flex items-center',

  /** A page of several sections (Advanced), and one of them: its title, then what it holds. */
  sections: 'space-y-10',
  section: 'space-y-3',
  /** A section that is one sentence and the button that does it, side by side. */
  split: 'flex items-start justify-between gap-6',

  /**
   * The Plugins list: a row a plugin, in columns that line up down the list: its id, what it gives (with the features
   * it needs under it, where it needs any), where it came from, and its switch.
   */
  plugins: `divide-y divide-line border border-line ${radius.card}`,
  plugin: 'grid grid-cols-[9rem_minmax(0,1fr)_5rem_3.5rem] items-center gap-x-4 min-h-11 px-3 py-2 text-sm',
  /** A plugin's id, and the ids of the features it needs: ids shown on purpose (`idText`). */
  pluginId: `${idText} justify-self-start max-w-full truncate`,
  pluginText: 'min-w-0',
  /** What a plugin gives. */
  said: 'text-ink-secondary truncate',
  /** What is wrong with a plugin, in the same place instead. */
  problem: 'text-danger-700 text-pretty',
  needs: 'mt-0.5 text-xs text-ink-faint truncate',
  /** A need that is off, which holds its feature off. */
  needOff: 'text-danger-700',
  /** Where a plugin came from: a registry source, or the app. */
  pluginSource: 'text-xs text-ink-muted truncate',
  pluginSwitch: 'flex justify-end',
  /** In the switch's place, why a plugin has none: the app requires it, or it is installed beside the CLI. */
  fixed: 'whitespace-nowrap text-xs text-ink-muted',

  /** A line that sticks over the list as it scrolls, on the sheet's own paper so the rows under it stay hidden. */
  pending: `${surface.sheet} py-1`,

  inlineBtn: `${button.base} ${button.secondary}`,
  inlineBtnDanger: `${button.base} ${button.danger}`,

  select: textField.select,
  selectWrapper: 'relative',
  selectChevron: `${ICONS.caretDown} ${textField.chevron}`,

  textInput: `w-72 max-w-full font-mono ${textField.input}`,

  /** The plugin registry: a row a source, dragged by the row into its place; higher overrides lower. */
  sources: `divide-y divide-line border border-line overflow-hidden ${radius.card}`,
  source: `relative flex items-center gap-3 h-12 ps-1.5 pe-3 bg-paper
           cursor-grab active:cursor-grabbing hover:bg-hovered transition-colors`,
  /** The row being dragged, left as a ghost of where it was. */
  sourceDragged: 'opacity-40 bg-sunken',
  /** The row it would land on: a bar on the edge it lands at. */
  dropAbove: 'before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-accent',
  dropBelow: 'before:absolute before:inset-x-0 before:bottom-0 before:h-0.5 before:bg-accent',
  grip: `inline-flex items-center justify-center size-7 shrink-0 ${radius.button} text-lg text-ink-muted
         hover:text-ink-strong hover:bg-pressed cursor-grab ${focusRing}`,
  gripGlyph: ICONS.grip,
  /** Where a source stands in the order. */
  sourceRank: `inline-flex items-center justify-center size-5 shrink-0 ${radius.pill}
               bg-sunken text-[0.6875rem] font-semibold tabular-nums text-ink-muted`,
  sourceName: 'w-20 shrink-0 text-sm font-medium text-ink',
  sourceUrl: `flex-1 min-w-0 font-mono ${textField.input}`,
  sourceState: 'ms-auto shrink-0 text-xs whitespace-nowrap',
  sourceFailed: 'text-danger-700',

  switchTrack: `relative flex h-5 w-9 cursor-pointer ${radius.pill}
                bg-track p-0.5 transition-colors
                data-[checked]:bg-accent ${focusRing}`,
  switchThumb: `pointer-events-none inline-block size-4 ${radius.pill} bg-field
                transition duration-200 ease-in-out
                translate-x-0 group-data-[checked]:translate-x-4`,
} as const;
