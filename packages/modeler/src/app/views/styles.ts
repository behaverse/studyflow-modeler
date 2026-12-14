import { button, choice } from '@modeler/app/ui/styles';

/** The views dialog (`app/views/ViewsDialog.tsx`) and the views it holds. */
export const view = {
  tabs: choice.track,
  tab: choice.base,
  tabIdle: choice.idle,
  tabSelected: choice.selected,
  /** A view's room: the same height whichever tab shows, filling the window with the dialog. */
  body: 'flex-1 flex flex-col min-h-[min(36rem,calc(100vh-10rem))] overflow-auto',
  /** A view that fills its room, a picture above its buttons (the manuscript's, the reporting documents'). */
  fill: 'flex-1 min-h-0 flex flex-col',
  /** What a view shows, said in full where its tab says it short (a reporting document's guideline and name). */
  heading: 'mb-2 text-sm font-semibold text-ink-strong',
  /** A view's own line under the tabs: what it counts, and its actions. */
  bar: `flex items-center gap-3 mb-2 text-xs text-ink-muted`,
  /** An action of that line that says what it does. */
  action: `${button.base} ${button.secondary}`,
  /** An empty view: what it needs, and the one press that starts it. */
  empty: `flex flex-col items-start gap-2 pt-2 text-sm text-ink-muted`,
  emptyAction: 'inline-flex items-center gap-1.5 h-7 px-3 rounded-md border border-line-control bg-field hover:bg-field-hover text-sm font-medium text-ink-secondary hover:text-ink-strong cursor-pointer transition-colors',
  /** A row or group of the selected element, in the selection's accent. */
  selected: 'bg-accent/[0.08] ring-1 ring-accent/30',
} as const;
