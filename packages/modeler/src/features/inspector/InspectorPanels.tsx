import { useMode } from '@modeler/app/mode';
import { useModeler } from '@modeler/app/useModeler';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';
import { Panel } from '@modeler/features/inspector/Panel';
import { toggle } from '@modeler/features/inspector/styles';
import { showInspector, useInspectorShown } from '@modeler/features/inspector/visibility';

export function InspectorShell() {
  return <Panel isVisible={useInspectorShown()} />;
}

/** Hidden outside edit mode (a simulation, a replay), as the inspector is. */
export function InspectorToggle() {
  const mode = useMode(useModeler());
  const isInspectorVisible = useInspectorShown();
  const inspectorTitle = isInspectorVisible ? t('Hide Inspector') : t('Show Inspector');
  if (mode !== 'edit') return null;
  return (
    <button type="button" title={inspectorTitle} aria-label={inspectorTitle} className={toggle.button} onClick={() => showInspector(!isInspectorVisible)}>
      <i className={`${isInspectorVisible ? ICONS.inspectorHide : ICONS.inspectorShow} ${toggle.icon}`} aria-hidden="true" />
    </button>
  );
}
