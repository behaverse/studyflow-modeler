/** Chrome, not canvas, so a zoom never shrinks it. Moving writes nothing (no undo step); the canvas's `scope` event also fires after a load. */

import { useCallback, useEffect, useState, Fragment } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { goToCrumb, planeCrumbs, type Crumb } from '@modeler/app/drilldown/commands';
import { breadcrumbs as s } from '@modeler/app/drilldown/styles';
import { t } from '@modeler/app/i18n';

export function Breadcrumbs({ className = '' }: { className?: string }) {
  const modeler = useModeler();
  const [crumbs, setCrumbs] = useState<Crumb[]>([]);

  useEffect(() => {
    const sync = (): void => setCrumbs(planeCrumbs(modeler));
    sync();
    const stops = [modeler.canvas.on('scope', sync), modeler.study.on('change', sync)];
    return () => stops.forEach((stop) => stop());
  }, [modeler]);

  const go = useCallback((crumb: Crumb) => {
    goToCrumb(modeler, crumb);
  }, [modeler]);

  if (crumbs.length < 2) return null;

  return (
    <div
      className={`${s.root} ${className}`}
      data-testid="drilldown-breadcrumbs"
      data-covers="top"
      aria-label={t('Diagram plane')}
    >
      {crumbs.map((crumb, index) => (
        <Fragment key={crumb.id}>
          {index > 0 && <span className={s.separator} aria-hidden="true">›</span>}
          {crumb.isCurrent ? (
            <span
              className={s.crumbCurrent}
              data-testid={`breadcrumb-${crumb.id}`}
              aria-current="page"
            >
              {crumb.label}
            </span>
          ) : (
            <button
              type="button"
              className={s.crumb}
              data-testid={`breadcrumb-${crumb.id}`}
              onClick={() => go(crumb)}
            >
              {crumb.label}
            </button>
          )}
        </Fragment>
      ))}
    </div>
  );
}
