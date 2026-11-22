import { ICONS } from '@modeler/app/icons';
import { radius, space } from '@modeler/app/ui/styles';
import { t } from '@modeler/app/i18n';

const s = {
  box: `flex flex-col gap-2 p-3 shrink-0 ${radius.card} border border-line-control bg-field/60 cursor-not-allowed`,
  input: `w-full h-10 resize-none bg-transparent text-sm text-ink-strong placeholder-ink-subtle
          focus:outline-none disabled:cursor-not-allowed`,
  foot: 'flex items-center justify-between gap-2',
  note: 'flex items-center gap-2 min-w-0 text-xs text-ink-faint',
  soon: `${space.token} ${radius.button} bg-hovered text-ink-faint`,
  send: `inline-flex items-center justify-center size-7 ${radius.pill} bg-pressed text-ink-subtle`,
} as const;

/**
 * Where a study or an analysis will be described in words for a model to write. Nothing reads it yet, so it is
 * disabled, and says so.
 */
export function Prompt() {
  return (
    <div className={s.box} data-testid="new-prompt">
      <textarea
        disabled
        aria-label={t('Describe a study or an analysis')}
        placeholder={t('Describe a study or an analysis...')}
        className={s.input}
      />
      <div className={s.foot}>
        <span className={s.note}>
          <span className={s.soon}>{t('Soon')}</span>
          {t('Use a template below')}</span>
        <button type="button" disabled aria-label={t('Create from the description')} className={s.send}>
          <i className={ICONS.moveUp} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
