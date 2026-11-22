import { useMode } from '@modeler/app/mode';
import { useModeler } from '@modeler/app/useModeler';
import { panels } from '@modeler/app/navbar/styles';
import { ICONS } from '@modeler/app/icons';
import { Panel } from '@modeler/features/inspector/Panel';
import { showInspector, useInspectorShown } from '@modeler/features/inspector/visibility';

/** The inspector at the right edge: open, or closed, when a selected step shows the inline inspector on the canvas. */
export function InspectorShell() {
  return <Panel isVisible={useInspectorShown()} />;
}

/** The nav bar's toggle of the inspector, which a simulation or a replay hides with the inspector. */
export function InspectorToggle() {
  const mode = useMode(useModeler());
  const isInspectorVisible = useInspectorShown();
  const inspectorTitle = isInspectorVisible ? 'Hide Inspector' : 'Show Inspector';
  if (mode !== 'edit') return null;
  return (
    <button type="button" title={inspectorTitle} aria-label={inspectorTitle} className={panels.toggle} onClick={() => showInspector(!isInspectorVisible)}>
      <i className={`${isInspectorVisible ? ICONS.inspectorHide : ICONS.inspectorShow} ${panels.inspectorIcon}`} aria-hidden="true" />
    </button>
  );
}
