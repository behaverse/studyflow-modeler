/** The transformation of a data association, the inspector's one field for a wire: `slot = selection`. */
import { Field, Label } from '@headlessui/react';
import { executeCommand } from '@modeler/app/editor/bus';
import { useModeler } from '@modeler/app/useModeler';
import { ExpressionRow } from '@modeler/features/inspector/inputs';
import { useInspectedModel } from '@modeler/features/inspector/hooks';
import { BPMN } from '@core/constants';
import { idOf, isElement } from '@core/model/index';
import { HelpTooltip } from '@modeler/features/inspector/widgets';
import { field as fld } from '@modeler/features/inspector/styles';
import { t } from '@modeler/app/i18n';

const TRANSFORMATION_DESCRIPTION = '`slot = selection`, either half optional.';

const ASSOCIATION_TYPES: ReadonlySet<string> = new Set([BPMN.DataInputAssociation, BPMN.DataOutputAssociation]);

export function WireTransformationSection({ element }: { element: any }) {
  const modeler = useModeler();
  const model = useInspectedModel();
  if (!element || !ASSOCIATION_TYPES.has(model.host(element))) return null;

  const expression = element.transformation;
  const body: string = (isElement(expression) ? expression.body : expression) as string ?? '';
  const isOutput = model.host(element) === BPMN.DataOutputAssociation;
  const source = model.get(idOf([element.sourceRef].flat()[0]) ?? undefined);
  const placeholder = isOutput ? 'result' : String(source?.name || source?.id || 'input');

  return (
    <Field className={fld.field}>
      <Label className={fld.label}>
        <HelpTooltip name="transformation" description={TRANSFORMATION_DESCRIPTION}>{t('Transformation')}</HelpTooltip>
      </Label>
      <ExpressionRow
        name="bpmn:transformation"
        placeholder={placeholder}
        value={body}
        onCommit={(next) => executeCommand(modeler, {
          type: 'UpdateTransformation', element, field: 'body', value: next,
        })}
      />
    </Field>
  );
}
