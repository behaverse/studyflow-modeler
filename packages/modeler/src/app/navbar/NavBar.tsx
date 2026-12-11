import { showCanvasView, useCanvasView } from '@modeler/app/canvasView';
import { contributions } from '@modeler/app/features';
import { Slot, slotFilled } from '@modeler/app/Slot';
import { useMode } from '@modeler/app/mode';
import { useModeler } from '@modeler/app/useModeler';
import { Breadcrumbs } from '@modeler/app/drilldown/Breadcrumbs';
import { AppMenu } from '@modeler/app/navbar/AppMenu';
import { FileStatus } from '@modeler/app/navbar/FileStatus';
import { row } from '@modeler/app/navbar/styles';
import { choice } from '@modeler/app/ui/styles';
import { t } from '@modeler/app/i18n';

/**
 * The top row: the study's bar (the app's menu and the file), where you are in the study, and at its end what the
 * features place there (the inspector's toggle). This places them; each draws itself. What you can do with the study is the composer's, at the bottom.
 */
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

      {/* Where you are, and whether the study shows as its flow or as a view a plugin puts in the canvas's place
          (`CanvasView`), when a plugin has one. A replay drives the view itself, so the trail stands down while one is
          open; the switch is the editor's. */}
      <div className={`${row.trail} ${row.middle}`}>
        {mode !== 'replay' && !canvasView && <Breadcrumbs />}
        {mode === 'edit' && canvasViews.length > 0 && (
          <div className={`${row.bar} ${row.panel} flex`} data-covers="top">
            <div className={choice.track} role="tablist" aria-label={t('Show the study as')}>
              {[{ id: undefined, label: t('Flow') }, ...canvasViews].map(({ id, label }) => (
                <button
                  key={label}
                  type="button"
                  role="tab"
                  aria-selected={id === canvasView}
                  className={`${choice.base} ${id === canvasView ? choice.selected : choice.idle}`}
                  onClick={() => showCanvasView(id)}
                >
                  {label}
                </button>
              ))}
            </div>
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
