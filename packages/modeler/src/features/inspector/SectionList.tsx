import { useId } from 'react';
import { Field, Fieldset } from '@headlessui/react';
import { attributeOverridesIn, type AttributeOverride } from '@core/model/parameters';
import type { Element } from '@core/model/index';
import type { AttributeSpec } from '@core/notation';
import { ICONS } from '@modeler/app/icons';
import { useInspectedElement, useInspectedModel } from '@modeler/features/inspector/hooks';
import { isAttributeVisible, sectionHead } from '@modeler/features/inspector/categories';
import { elementKey } from '@modeler/features/inspector/element';
import { AttributeInput, OverriddenInput } from '@modeler/features/inspector/registry';
import { inspectorSections } from '@modeler/features/inspector/sections';
import { inspector as s, field as fld } from '@modeler/features/inspector/styles';
import { foldSection, useOpenSections } from '@modeler/features/inspector/visibility';

function AttributeFields({ attrDefs }: { attrDefs: AttributeSpec[] }) {
  const element = useInspectedElement();
  const model = useInspectedModel();
  // The attributes that the Parameters wired into the element set on it.
  const overrides = element ? attributeOverridesIn(model, element) : new Map<string, AttributeOverride>();
  return (
    <>
      {attrDefs.map((attrDef: AttributeSpec) => (
        <AttributeField
          key={`${elementKey(element)}:${attrDef.ns.prefix}:${attrDef.ns.name}`}
          attrDef={attrDef}
          override={attrDef.isAttr ? overrides.get(attrDef.ns.localName) : undefined}
        />
      ))}
    </>
  );
}

function AttributeField({ attrDef, override }: { attrDef: AttributeSpec; override?: AttributeOverride }) {
  const element = useInspectedElement();
  const model = useInspectedModel();

  if (!isAttributeVisible(model, attrDef, element)) return null;

  return (
    <Field className={fld.field}>
      {override ? <OverriddenInput attrDef={attrDef} override={override} /> : <AttributeInput attrDef={attrDef} />}
    </Field>
  );
}

type SectionProps = {
  element: Element;
  /** The category the section shows, as the schemas name it. */
  category: string;
  attrDefs: AttributeSpec[];
  readOnly: boolean;
};

/** One category: its title, which folds it, then its attributes' fields and what the features draw under them. */
function Section({ element, category, attrDefs, readOnly }: SectionProps) {
  const model = useInspectedModel();
  const unfolded = useOpenSections().includes(category);
  const body = useId();
  const { title, description } = sectionHead(model, element, category);
  return (
    <section className={s.section}>
      <h2>
        <button
          type="button"
          className={s.sectionToggle}
          aria-expanded={unfolded}
          aria-controls={unfolded ? body : undefined}
          title={description}
          data-testid="inspector-section"
          data-section={category}
          onClick={() => foldSection(category, !unfolded)}
        >
          <i className={`${ICONS.chevronRight} ${s.sectionCaret} ${unfolded ? s.sectionCaretOpen : ''}`} aria-hidden="true" />
          {title}
        </button>
      </h2>
      {unfolded && (
        // A fieldset, so a review makes every field read-only at once while the title still folds.
        <Fieldset disabled={readOnly} className={s.fields}>
          <div id={body} className={s.sectionBody}>
            <AttributeFields attrDefs={attrDefs} />
            {inspectorSections().filter((section) => section.category === category).map(({ name, Section: Drawn }) => (
              <Drawn key={`${name}:${elementKey(element)}`} element={element} />
            ))}
          </div>
        </Fieldset>
      )}
    </section>
  );
}

type Props = {
  element: Element;
  categories: [string, AttributeSpec[]][];
  /** Every field reads only (a review): the sections still fold, so each can be looked at. */
  readOnly?: boolean;
};

/**
 * The inspected element's fields as one list of sections that fold, a category of the schemas each, in the schemas'
 * order: nothing is behind a tab, and the panel scrolls. General is open until a person folds it and the others are
 * folded until one is opened; a section stays as it was left, whatever element the inspector goes on to show.
 */
export function SectionList({ element, categories, readOnly = false }: Props) {
  return (
    <>
      {categories.map(([category, attrDefs]) => (
        <Section key={category} element={element} category={category} attrDefs={attrDefs} readOnly={readOnly} />
      ))}
    </>
  );
}
