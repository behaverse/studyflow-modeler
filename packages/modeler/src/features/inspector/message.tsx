import { attributeLabel, t } from '@modeler/app/i18n';
import { executeCommand } from '@modeler/app/editor/bus';
import { useModeler } from '@modeler/app/useModeler';
import { HelpTooltip } from '@modeler/features/inspector/widgets';
import { PlainEnumSelect } from '@modeler/features/inspector/inputs';
import { toOptions } from '@modeler/features/inspector/options';
import { messageStructureOf } from '@modeler/features/inspector/stateProperties';
import { useInspectedModel } from '@modeler/features/inspector/hooks';
import { field as s } from '@modeler/features/inspector/styles';
import { BPMN } from '@core/constants';

const MESSAGE_DESCRIPTION = t('What the message carries, by a name a runner knows. Empty, anything fits.');

/** A message flow's `messageRef`, picked among the structures the loaded schemas' `MessageStructureEnum` declares. */
export function MessageSection({ element }: { element: any }) {
  const modeler = useModeler();
  const model = useInspectedModel();
  if (!element || model.host(element) !== BPMN.MessageFlow) return null;
  const structures = [{ name: 'unnamed', value: '' }, ...toOptions(model.metamodel.catalog.enumOf('MessageStructureEnum')?.literals)];

  return (
    <div className={s.field} data-testid="message-section">
      <div className={s.label}>
        <HelpTooltip name="messageRef" description={MESSAGE_DESCRIPTION}>{attributeLabel('messageRef')}</HelpTooltip>
      </div>
      <PlainEnumSelect
        name="messageRef"
        ariaLabel={t('Message')}
        value={messageStructureOf(model, element)}
        literalValues={structures}
        onCommit={(structureRef) => executeCommand(modeler, { type: 'UpdateMessage', element, structureRef })}
      />
    </div>
  );
}
