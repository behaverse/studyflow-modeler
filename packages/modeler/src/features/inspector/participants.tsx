/** Who takes each band of a choreography task, and what kind of actor a pool is. */
import { Field, Label } from '@headlessui/react';
import { attributeLabel, t } from '@modeler/app/i18n';
import { BPMN } from '@core/constants';
import { actorIn, bandsOf, isTypedChoreography } from '@core/model/choreography';
import { idOf, type Value } from '@core/model/index';
import { listParticipants, participantKind, participantKinds, setParticipantKind, type ParticipantKind } from '@core/model/choreography';
import { useModeler } from '@modeler/app/useModeler';
import { useInspectedModel } from '@modeler/features/inspector/hooks';
import { GoTo, HelpTooltip } from '@modeler/features/inspector/widgets';
import { Combo, ListPicker } from '@modeler/features/inspector/pickers';
import { field as s } from '@modeler/features/inspector/styles';

const TOP_HELP = t('Who is on the top band: a pool, or a new name.');
const BOTTOM_HELP = t('Who is on the bottom band: a pool, or a new name.');
const TAKER_HELP = t('Who takes this task: a pool, or a new name. Empty, whoever runs its pool.');
const INITIATOR_HELP = t('Which band starts. It is drawn light.');
const KIND_HELP = t('What kind of actor plays this pool.');

export function ChoreographyParticipantsSection({ element }: { element: any }) {
  const model = useInspectedModel();
  if (!element || model.host(element) !== BPMN.ChoreographyTask) return null;
  return <ParticipantFields key={element.id} element={element} />;
}

/** An actor's kind is its pool's. */
function kindLabel(kind: ParticipantKind | undefined): string {
  return kind?.label ?? attributeLabel('kindUntyped');
}

/** Typed text picks the actor of that name, else renames the band's own; a typed task's empty band falls to its pool. */
function ParticipantField({ element, field, participant, label, help, declared, typed, fallback = '' }: {
  element: any; field: 'top' | 'bottom'; participant: any; label: string; help: string; declared: any[]; typed: boolean; fallback?: string;
}) {
  const modeler = useModeler();
  const model = useInspectedModel();
  const name = participant?.name ?? fallback; // a plain task's band reads its placeholder until someone is named
  const kind = participantKind(model, participant);
  const pick = (chosen: any | null) =>
    modeler.study.bands({ id: String(element.id), [field]: chosen ? { participant: String(chosen.id) } : null });
  // Typing narrows the list to matching participants, so Enter on a name no one has commits the text itself.
  const commitText = (text: string) => {
    const typedText = text.trim();
    if (!typedText || typedText === name) return;
    const match = declared.find((p: any) => String(p.name ?? '').toLowerCase() === typedText.toLowerCase());
    if (match) pick(match);
    else modeler.study.bands({ id: String(element.id), [field]: { name: typedText } });
  };
  const options = declared.map((p: any) => {
    const its = participantKind(model, p);
    return { name: String(p.name || p.id), value: String(p.id), aside: its ? `(${kindLabel(its)})` : undefined };
  });
  return (
    <Field className={s.field}>
      <Label className={s.label}>
        {participant && (
          <GoTo
            id={String(participant.id)}
            title={t('Go to {name}: {kind}', { name: String(participant.name || participant.id), kind: kindLabel(kind) })}
            testId={`choreography-${field}-kind`}
          />
        )}
        <HelpTooltip name="participantRef" description={help}>{label}</HelpTooltip>
      </Label>
      <Combo
        name={`choreography:${field}`}
        label={field === 'top' ? t('top band') : t('bottom band')}
        chevron={field === 'top' ? t('top band choices') : t('bottom band choices')}
        placeholder={typed ? attributeLabel('participantFromPool') : undefined}
        none={attributeLabel('participantNone')}
        enter
        value={participant?.id ?? ''}
        text={name}
        options={options}
        onPick={(id) => pick(id === '' ? null : declared.find((p: any) => p.id === id) ?? null)}
        onType={commitText}
      />
    </Field>
  );
}

/** For a pool no schema types yet; a typed pool's kind is its type's own attribute (`actorType`). */
export function ActorKindSection({ element }: { element: any }) {
  const modeler = useModeler();
  const model = useInspectedModel();
  if (!element || model.host(element) !== BPMN.Participant || model.extensionType(element)) return null;
  const kinds = [{ name: kindLabel(undefined), value: '' }, ...participantKinds(model.metamodel.catalog).map((k) => ({ name: k.label, value: k.id }))];
  return (
    <Field className={s.field}>
      <Label className={s.label}>
        <HelpTooltip name="participantKind" description={KIND_HELP}>{attributeLabel('participantKind')}</HelpTooltip>
      </Label>
      <div data-testid="participant-kind">
        <ListPicker
          name="participant:kind"
          label={t('Actor kind')}
          value={participantKind(model, element)?.id ?? ''}
          options={kinds}
          onPick={(next) => modeler.study.revise(String(element.id), (pool, model) => setParticipantKind(model, pool, next))}
        />
      </div>
    </Field>
  );
}

function ParticipantFields({ element }: { element: any }) {
  const modeler = useModeler();
  const model = useInspectedModel();
  const bands = bandsOf(model, element);
  const refs = (Array.isArray(element.participantRef) ? element.participantRef : []).map((ref: Value) => model.get(idOf(ref) ?? undefined));
  const declared = listParticipants(model);
  const typed = isTypedChoreography(model, element);
  const commitInitiator = (value: 'top' | 'bottom') =>
    modeler.study.bands({ id: String(element.id), initiator: value });

  if (typed) {
    // A typed task presents itself (its upper band reads from the task); its one participant takes it.
    return <ParticipantField element={element} field="bottom" participant={actorIn(model, element)} label={attributeLabel('participant')} help={TAKER_HELP} declared={declared} typed />;
  }

  return (
    <>
      <ParticipantField element={element} field="top" participant={refs[0]} label={attributeLabel('participantTop')} help={TOP_HELP} declared={declared} typed={false} fallback={bands.top} />
      <ParticipantField element={element} field="bottom" participant={refs[1]} label={attributeLabel('participantBottom')} help={BOTTOM_HELP} declared={declared} typed={false} fallback={bands.bottom} />
      <Field className={s.field}>
        <Label className={s.label}>
          <HelpTooltip name="initiatingParticipantRef" description={INITIATOR_HELP}>{attributeLabel('initiatingParticipant')}</HelpTooltip>
        </Label>
        <ListPicker
          label={t('Initiator')}
          value={bands.initiator}
          options={[{ name: bands.top, value: 'top' }, { name: bands.bottom, value: 'bottom' }]}
          onPick={(value) => commitInitiator(value as 'top' | 'bottom')}
        />
      </Field>
    </>
  );
}
