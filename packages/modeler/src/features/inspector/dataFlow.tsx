/** The inputs and outputs sections: an activity's data associations and their bindings. Pure helpers in `dataNeighbors.ts`. */
import { Listbox, ListboxButton, ListboxOption, ListboxOptions, Textarea } from '@headlessui/react';
import type { ChangeEvent } from 'react';
import { ICONS } from '@modeler/app/icons';
import { executeCommand } from '@modeler/app/editor/bus';
import { useModeler } from '@modeler/app/useModeler';
import { useRevision } from '@modeler/app/editor/hooks';
import { useInspectedElement, useInspectedModel } from '@modeler/features/inspector/hooks';
import { HelpTooltip, Reference } from '@modeler/features/inspector/widgets';
import { getBindableData, getInferredDataNeighbors, supportsDataAssociations, type DataNeighbor } from '@modeler/features/inspector/dataNeighbors';
import { field as s } from '@modeler/features/inspector/styles';
import { t } from '@modeler/app/i18n';

const INPUT_DESCRIPTION = t('What this step reads, slot by slot (`X = folds[\'train\']`).');

const OUTPUT_DESCRIPTION = t('Where its result goes: a part of `result`, or all of it when blank.');

type Direction = 'input' | 'output';

export function DataFlowSection({ direction }: { direction: Direction }) {
  const element = useInspectedElement();
  const model = useInspectedModel();
  const modeler = useModeler();

  // What an activity reads and writes is drawn on the canvas: read again when the study changes.
  useRevision(modeler);

  if (!element) return null;
  const list = direction === 'input' ? 'inputs' : 'outputs';
  if (!supportsDataAssociations(model, element, list)) return null;
  const neighbors = getInferredDataNeighbors(model, element, list);
  const available = getBindableData(modeler.study, element, list);
  if (neighbors.length === 0 && available.length === 0) return null;

  const dispatch = (command: any) =>
    executeCommand(modeler, { type: 'UpdateDataBinding', element, direction, ...command });

  const row = (neighbor: DataNeighbor) => {
    // The name a binding binds is fixed: the reference it is, one click from where it is shown.
    const reference = (
      <Reference
        name={neighbor.name}
        id={neighbor.at}
        title={neighbor.outerScope
          ? t('Go to {name} in {scope}', { name: neighbor.name, scope: neighbor.outerScope })
          : t('Go to {name}', { name: neighbor.name })}
      />
    );
    if (!neighbor.associationId) {
      const bound = neighbor.binding && <span className={s.dataFlowText}>{direction === 'output' ? `= ${neighbor.binding}` : `${neighbor.binding} =`}</span>;
      return (
        <div key={neighbor.name} className={s.dataFlowRow}>
          <span className={s.dataFlowValue} title={neighbor.kind}>
            {direction === 'output' ? <>{reference}{bound}</> : <>{bound}{reference}</>}
          </span>
        </div>
      );
    }

    const associationId = neighbor.associationId;
    const name = <span className={s.bindReference}>{reference}</span>;
    const equals = (
      <span className={s.dataFlowEquals} aria-hidden="true">=</span>
    );
    const binding = (
      // A textarea rather than an input, because an input cannot wrap a long expression.
      <Textarea
        aria-label={t('Transformation for {name}', { name: neighbor.name })}
        rows={1}
        placeholder={direction === 'input' ? neighbor.name : 'result'}
        value={neighbor.binding ?? ''}
        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
          dispatch({
            action: 'set-binding', associationId,
            value: e.target.value.replace(/\s*\n\s*/g, ' '),
          })}
        className={s.dataFlowBindInput}
      />
    );
    return (
      <div key={associationId} className={s.bindRow}>
        {direction === 'output' ? <>{name}{equals}{binding}</> : <>{binding}{equals}{name}</>}
        <button
          type="button"
          aria-label={t('Unbind {name}', { name: neighbor.name })}
          onClick={() => dispatch({ action: 'unbind', associationId })}
          className={s.stateRemoveBtn}
        >
          <i className={`${ICONS.close} text-sm`} />
        </button>
      </div>
    );
  };

  const group = (label: string, description: string) => {
    return (
      <div className={s.field}>
        <div className={s.wideLabel}>
          <HelpTooltip
            name={`bpmn:Data${direction === 'input' ? 'Input' : 'Output'}Association`}
            description={description}
          >
            {label}
          </HelpTooltip>
          <span className={s.labelActions}>
            {available.length > 0 && (
              <Listbox
                value=""
                onChange={(dataId: string) => dispatch({ action: 'bind', dataId })}
              >
                <ListboxButton
                  data-testid={`bind-${direction}`}
                  aria-label={t('Add {direction} association', { direction })}
                  className={s.labelAddBtn}
                >
                  <i className={`${ICONS.plus} text-base`} />
                </ListboxButton>
                <ListboxOptions anchor="bottom end" className={s.labelMenuOptions}>
                  {available.map(({ id, label }) => (
                    <ListboxOption key={id} value={id} className={s.comboOption}>{label}</ListboxOption>
                  ))}
                </ListboxOptions>
              </Listbox>
            )}
          </span>
        </div>
        {neighbors.length > 0 && (
          <div className={s.boxList}>{neighbors.map(row)}</div>
        )}
      </div>
    );
  };

  return (
    <div data-testid={`data-flow-${direction}s`} className={s.section}>
      {direction === 'input'
        ? group('Inputs', INPUT_DESCRIPTION)
        : group('Outputs', OUTPUT_DESCRIPTION)}
    </div>
  );
}
