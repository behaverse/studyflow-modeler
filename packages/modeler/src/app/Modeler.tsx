import { useEffect, useRef } from 'react';

import { useModeler } from '@modeler/app/useModeler';
import { ICONS } from '@modeler/app/icons';
import { surface } from '@modeler/app/ui/styles';
import { t } from '@modeler/app/i18n';

const s = {
  root: 'relative flex flex-1 h-full',
  starting: 'App flex h-screen',
  loading: `flex flex-1 text-center ${surface.canvas}`,
  loadingSpinner: 'm-auto animate-spin',
  loadingIcon: `${ICONS.spinner} text-ink-faint text-[3rem]`,
  bootError: `flex flex-1 items-center justify-center p-8 ${surface.canvas}`,
  bootErrorText: `max-w-prose text-sm text-ink`,
} as const;

/** The canvas, where the app's layout puts it: the editor drew it in an element of its own (`app/boot.ts`), placed here. */
export function Modeler() {
  const modeler = useModeler();
  const place = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = modeler.canvas.getContainer();
    place.current!.append(canvas);
    return () => canvas.remove();
  }, [modeler]);

  return <div className={s.root} ref={place} />;
}

/** What the page shows while the modeler starts (`boot`). */
export function Starting() {
  return (
    <div className={s.starting} data-testid="modeler-app">
      <div className={s.loading} data-testid="modeler-loading">
        <div role="status" className={s.loadingSpinner} aria-label={t('Loading modeler')}>
          <span className={s.loadingIcon}></span>
          <span className="sr-only">{t('Loading...')}</span>
        </div>
      </div>
    </div>
  );
}

/** What the page shows when the modeler could not start. */
export function StartFailed({ error }: { error: unknown }) {
  return (
    <div className={s.starting} data-testid="modeler-app">
      <div className={s.bootError} data-testid="modeler-boot-error" role="alert">
        <p className={s.bootErrorText}>
          {t('The modeler could not start. Reload the page to try again. {reason}', { reason: error instanceof Error ? error.message : String(error) })}
        </p>
      </div>
    </div>
  );
}
