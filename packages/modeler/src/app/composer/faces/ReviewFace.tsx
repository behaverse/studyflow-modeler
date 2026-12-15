import { CloseButton, Popover, PopoverButton, PopoverPanel } from '@headlessui/react';
import { useModeler } from '@modeler/app/useModeler';
import { acceptReview, discardReview } from '@modeler/app/review/commands';
import { goToElement } from '@modeler/app/shape/goToElement';
import { review as s } from '@modeler/app/composer/styles';
import { ICONS } from '@modeler/app/icons';
import { useReview } from '@modeler/app/editor/hooks';
import type { ReviewChange } from '@modeler/app/review/store';
import { t } from '@modeler/app/i18n';

const KIND_ICONS: Record<ReviewChange['kind'], string> = { added: ICONS.added, changed: ICONS.changed, removed: ICONS.removed };
const KIND_NAMES: Record<ReviewChange['kind'], string> = { added: t('Added'), changed: t('Changed'), removed: t('Removed') };

/** A version written into the linked file elsewhere stands on the canvas until accepted or discarded. */
export function ReviewFace() {
  const modeler = useModeler();
  const review = useReview(modeler);
  if (!review) return null;
  const count = review.changes.length;

  return (
    <>
      <span className={s.label}>
        <i className={ICONS.review} aria-hidden="true" />
        {t('Review')}</span>
      <Popover className="flex min-w-0">
        <PopoverButton className={s.summary} title={t('What the version on disk changes')} data-testid="review-changes">
          <span className="shrink-0">{t('{count} changes in', { count })}</span>
          <span className={s.file}>{review.file}</span>
          <i className={`${ICONS.caretDown} ${s.caret}`} aria-hidden="true" />
        </PopoverButton>
        <PopoverPanel anchor="top start" className={s.list} data-testid="review-list">
          <div className={s.listHeader}>{t('Changes on disk')}</div>
          {review.changes.map((change) => (
            <CloseButton
              key={`${change.kind}-${change.id}`}
              className={s.row}
              disabled={change.kind === 'removed'}
              title={change.kind === 'removed' ? t('{removed}: no longer in the study', { removed: KIND_NAMES.removed }) : t('{kind}: show it', { kind: KIND_NAMES[change.kind] })}
              onClick={() => goToElement(modeler, change.id)}
            >
              <i className={`${KIND_ICONS[change.kind]} ${s.kind[change.kind]}`} aria-label={KIND_NAMES[change.kind]} />
              <span className={s.rowName}>{change.label}</span>
              <span className={s.rowWhat}>{change.kind === 'changed' && change.what.length > 0 ? change.what.join(', ') : change.type}</span>
            </CloseButton>
          ))}
        </PopoverPanel>
      </Popover>
      <span className="flex-1" />
      <button
        type="button"
        className={s.discard}
        title={t('Keep yours; the next save writes it')}
        onClick={() => discardReview(modeler)}
      >
        {t('Discard')}</button>
      <button
        type="button"
        className={s.accept}
        title={t('Keep the version on disk, as one step you can undo')}
        onClick={() => acceptReview(modeler)}
      >
        {t('Accept')}</button>
    </>
  );
}
