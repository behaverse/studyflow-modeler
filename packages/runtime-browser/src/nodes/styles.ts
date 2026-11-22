export const nodeStyles = {
  card: 'flex flex-col items-center justify-center min-h-full bg-stone-50 px-6 py-10 overflow-y-auto',
  panel: 'w-full max-w-2xl bg-white rounded-lg shadow-sm border border-stone-200 p-6 flex flex-col gap-4',
  title: 'text-2xl font-semibold text-stone-900',
  subtitle: 'text-sm text-stone-500',
  body: 'text-stone-800 whitespace-pre-wrap leading-relaxed',
  actions: 'flex gap-3 justify-end pt-2',
  primaryButton:
    'bg-fuchsia-800 enabled:hover:bg-fuchsia-900 text-white text-sm font-medium px-4 py-2 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
  secondaryButton:
    'bg-stone-200 hover:bg-stone-300 text-stone-800 text-sm font-medium px-4 py-2 rounded transition-colors',
  formItem: 'flex flex-col gap-2 border-b border-stone-100 pb-3 last:border-b-0',
  formPrompt: 'text-sm text-stone-800',
  scaleRow: 'flex flex-wrap gap-2',
  // The radio is hidden and its label drawn instead, so the label shows the keyboard's focus.
  scaleOption:
    'cursor-pointer flex items-center gap-2 px-3 py-1.5 border border-stone-200 rounded text-xs hover:bg-stone-50 has-focus-visible:ring-2 has-focus-visible:ring-fuchsia-300',
  scaleOptionSelected: 'bg-fuchsia-50 border-fuchsia-300 text-fuchsia-900',
  textarea:
    'w-full min-h-[120px] border border-stone-300 rounded p-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-fuchsia-300',
  consentBox:
    'border border-stone-200 rounded p-4 bg-stone-50 max-h-[50vh] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed',
  consentFrame: 'w-full h-[50vh] border border-stone-200 rounded',
  codeBlock: 'font-mono text-sm text-stone-900 break-all',
  completionBox: 'flex flex-col gap-2',
  completionLabel: 'text-base font-semibold text-stone-900',
  completionCode: 'font-mono text-2xl text-stone-900 break-all select-all',
  redirectInfo: 'text-sm text-stone-600',
  countdown: 'font-mono text-4xl tabular-nums text-stone-900 text-center py-4',
} as const;
