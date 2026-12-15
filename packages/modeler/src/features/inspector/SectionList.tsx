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
import { SECTIONS } from '@modeler/features/inspector/sections';
import { inspector as s, field as fld } from '@modeler/features/inspector/styles';
import { foldSection, useOpenSections } from '@modeler/features/inspector/visibility';

function AttributeFields({ attrDefs }: { attrDefs: AttributeSpec[] }) {
  const element = useInspectedElement();
  const model = useInspectedModel();
  // The attributes that Parameters wired into the element set on it.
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
  category: string;
  attrDefs: AttributeSpec[];
  readOnly: boolean;
};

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
            {SECTIONS.filter((section) => section.category === category).map(({ name, Section: Drawn }) => (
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
  /** In a review every field reads only, but the sections still fold. */
  readOnly?: boolean;
};

/** One folding section per schema category, in the schemas' order, never tabs; General starts open, the rest folded. */
export function SectionList({ element, categories, readOnly = false }: Props) {
  return (
    <>
      {categories.map(([category, attrDefs]) => (
        <Section key={category} element={element} category={category} attrDefs={attrDefs} readOnly={readOnly} />
      ))}
    </>
  );
}
