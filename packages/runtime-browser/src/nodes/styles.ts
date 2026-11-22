export const nodeStyles = {
  card: 'flex flex-col items-center justify-center min-h-full bg-runner-page px-6 py-10 overflow-y-auto',
  panel: 'w-full max-w-2xl bg-runner-sheet rounded-lg shadow-sm border border-runner-line p-6 flex flex-col gap-4',
  title: 'text-2xl font-semibold text-ink-strong',
  subtitle: 'text-sm text-ink-faint',
  body: 'text-ink whitespace-pre-wrap leading-relaxed',
  actions: 'flex gap-3 justify-end pt-2',
  primaryButton:
    'bg-runner-accent enabled:hover:bg-runner-accent-hover text-on-accent text-sm font-medium px-4 py-2 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
  secondaryButton:
    'bg-runner-control hover:bg-runner-control-hover text-ink text-sm font-medium px-4 py-2 rounded transition-colors',
  formItem: 'flex flex-col gap-2 border-b border-runner-rule pb-3 last:border-b-0',
  formPrompt: 'text-sm text-ink',
  scaleRow: 'flex flex-wrap gap-2',
  // The radio is hidden and its label drawn instead, so the label shows the keyboard's focus.
  scaleOption:
    'cursor-pointer flex items-center gap-2 px-3 py-1.5 border border-runner-line rounded text-xs hover:bg-runner-page has-focus-visible:ring-2 has-focus-visible:ring-runner-choice-line',
  scaleOptionSelected: 'bg-runner-choice border-runner-choice-line text-runner-choice-ink',
  textarea:
    'w-full min-h-[120px] border border-runner-line-strong rounded p-2 text-sm text-ink-strong focus:outline-none focus:ring-2 focus:ring-runner-choice-line',
  consentBox:
    'border border-runner-line rounded p-4 bg-runner-page max-h-[50vh] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed',
  consentFrame: 'w-full h-[50vh] border border-runner-line rounded',
  codeBlock: 'font-mono text-sm text-ink-strong break-all',
  completionBox: 'flex flex-col gap-2',
  completionLabel: 'text-base font-semibold text-ink-strong',
  completionCode: 'font-mono text-2xl text-ink-strong break-all select-all',
  redirectInfo: 'text-sm text-ink-muted',
  countdown: 'font-mono text-4xl tabular-nums text-ink-strong text-center py-4',
} as const;
