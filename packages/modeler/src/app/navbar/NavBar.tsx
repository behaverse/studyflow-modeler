import { showCanvasView, useCanvasView } from '@modeler/app/canvasView';
import { contributions } from '@modeler/app/features';
import { Slot, slotFilled } from '@modeler/app/Slot';
import { useMode } from '@modeler/app/mode';
import { useModeler } from '@modeler/app/useModeler';
import { Breadcrumbs } from '@modeler/app/drilldown/Breadcrumbs';
import { AppMenu } from '@modeler/app/navbar/AppMenu';
import { FileStatus } from '@modeler/app/navbar/FileStatus';
import { row } from '@modeler/app/navbar/styles';
import { Choices } from '@modeler/app/ui/Choices';
import { t } from '@modeler/app/i18n';

export function NavBar() {
  const mode = useMode(useModeler());
  const canvasView = useCanvasView();
  const canvasViews = contributions('canvasViews');

  return (
    <div className={row.band}>
      <div className={`${row.bar} ${row.panel} ${row.study}`} data-covers="top">
        <AppMenu />
        {/* The file, not the study: the study's name is the inspector's, shown while nothing is selected. */}
        <div className={row.fileSlot}>
          <FileStatus />
        </div>
      </div>

      {/* A replay drives the view itself, so the trail stands down while one is open. */}
      <div className={`${row.trail} ${row.middle}`}>
        {mode !== 'replay' && !canvasView && <Breadcrumbs />}
        {mode === 'edit' && canvasViews.length > 0 && (
          <div className={`${row.bar} ${row.panel} flex`} data-covers="top">
            <Choices
              role="tabs"
              label={t('Show the study as')}
              options={[{ id: undefined, label: t('Flow') }, ...canvasViews]}
              value={canvasView}
              onPick={showCanvasView}
            />
          </div>
        )}
      </div>

      {/* A simulation or a replay hides the inspector, and its toggle with it. */}
      {mode === 'edit' && slotFilled('navbar-end') && (
        <div className={`${row.bar} ${row.panel} ${row.actions}`} data-covers="top">
          <Slot name="navbar-end" />
        </div>
      )}
    </div>
  );
}
