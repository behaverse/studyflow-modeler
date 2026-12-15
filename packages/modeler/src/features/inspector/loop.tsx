/** An activity's `loopCharacteristics`. */
import { Checkbox, Field, Input, Label } from '@headlessui/react';
import type { ChangeEvent } from 'react';
import { attributeLabel, t } from '@modeler/app/i18n';
import { getAttributeSpec } from '@core/element';
import { setLoop } from '@modeler/features/inspector/edits';
import { useModeler } from '@modeler/app/useModeler';
import { useInspectedElement, useInspectedModel } from '@modeler/features/inspector/hooks';
import { CheckIcon, HelpTooltip } from '@modeler/features/inspector/widgets';
import { ExpressionRow } from '@modeler/features/inspector/inputs';
import { ListPicker } from '@modeler/features/inspector/pickers';
import {
  getLoopCharacteristics,
  LOOP_STATE_BY_KIND,
  loopKindOf,
  supportsLoopCharacteristics,
  type LoopKind,
} from '@modeler/features/inspector/loopCharacteristics';
import { field as s } from '@modeler/features/inspector/styles';

const KIND_OPTIONS: LoopKind[] = ['none', 'loop', 'parallel', 'sequential'];

const KIND_DESCRIPTION = t('How it repeats.');

const LOOP_MAXIMUM_DESCRIPTION = t('At most this many rounds. Set one so the loop ends.');

const TEST_BEFORE_DESCRIPTION = t('Check the condition before each round, not after.');

function expressionText(value: any): string {
  if (typeof value === 'string') return value;
  return value?.body ?? '';
}

export function LoopSection() {
  const element = useInspectedElement();
  const model = useInspectedModel();
  const modeler = useModeler();

  const loopCharacteristics = getLoopCharacteristics(element);
  const kind = loopKindOf(element);

  if (!supportsLoopCharacteristics(model, element)) return null;

  const setKind = (next: LoopKind) => {
    if (next === kind) return;
    const state = next === 'none' ? null : LOOP_STATE_BY_KIND[next];
    setLoop(modeler.study, element, state?.loopType ?? null, state?.properties);
  };

  const setField = (name: string, value: any) => {
    setLoop(modeler.study, element, loopCharacteristics!.type, { [name]: value });
  };

  const commitLoopMaximum = (raw: string) => {
    if (raw.trim() === '') return setField('loopMaximum', undefined);
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed)) setField('loopMaximum', parsed);
  };

  const conditionDef = loopCharacteristics
    ? getAttributeSpec(model.metamodel.catalog, loopCharacteristics.type, 'loopCondition')
    : undefined;

  return (
    <div data-testid="loop-section" className={s.section}>
      <Field className={s.field}>
        <Label className={s.label}>
          <HelpTooltip name="loopCharacteristics" description={KIND_DESCRIPTION}>{attributeLabel('loopKind')}</HelpTooltip>
        </Label>
        <ListPicker
          testId="loop-kind"
          label={attributeLabel('loopKind')}
          value={kind}
          options={KIND_OPTIONS.map((option) => ({ name: attributeLabel(`loopKind-${option}`), value: option }))}
          onPick={(next) => setKind(next as LoopKind)}
        />
      </Field>

      {kind === 'loop' && (
        <>
          <Field className={s.field}>
            <Label className={s.label}>
              <HelpTooltip name="loopCondition" description={conditionDef?.description}>{attributeLabel('loopCondition')}</HelpTooltip>
            </Label>
            <ExpressionRow
              name="loopCondition"
              placeholder={t('score < 0.9')}
              value={expressionText(loopCharacteristics?.loopCondition)}
              onCommit={(next) => setField('loopCondition', next)}
            />
          </Field>
          <Field className={s.field}>
            <Label className={s.label}>
              <HelpTooltip name="loopMaximum" description={LOOP_MAXIMUM_DESCRIPTION}>{attributeLabel('loopMaximum')}</HelpTooltip>
            </Label>
            <Input
              name="loopMaximum"
              type="number"
              min={1}
              step={1}
              value={String(loopCharacteristics?.loopMaximum ?? '')}
              onChange={(e: ChangeEvent<HTMLInputElement>) => commitLoopMaximum(e.target.value)}
              className={s.textInput}
            />
          </Field>
          <Field className={s.field}>
            <Checkbox
              name="testBefore"
              checked={loopCharacteristics?.testBefore === true}
              onChange={(checked: boolean) => setField('testBefore', checked)}
              className={s.checkbox}
            >
              <CheckIcon />
            </Checkbox>
            <Label className={s.checkLabel}>
              <HelpTooltip name="testBefore" description={TEST_BEFORE_DESCRIPTION} wide={false}>{attributeLabel('testBefore')}</HelpTooltip>
            </Label>
          </Field>
        </>
      )}
    </div>
  );
}
