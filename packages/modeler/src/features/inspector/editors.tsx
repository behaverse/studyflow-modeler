import type { AttributeSpec } from '@core/notation';
import { Button } from '@headlessui/react';
import { Select } from '@modeler/app/ui/Select';
import { useMemo, useState } from 'react';
import Editor from 'react-simple-code-editor';
import Prism from 'prismjs';
import 'prismjs/components/prism-yaml';
import 'prismjs/components/prism-python';
import 'prismjs/themes/prism.css';
import { attributeLabel, t } from '@modeler/app/i18n';
import { ICONS } from '@modeler/app/icons';
import { useInspectedModel } from '@modeler/features/inspector/hooks';
import { readAttribute } from '@core/model/index';
import { isYamlMappingProperty } from '@core/model/spelling';
import { mappingError, type MappingError } from '@core/model/yaml/mistake';
import { setAttributes } from '@modeler/features/inspector/edits';
import { useAttributeState } from '@modeler/features/inspector/hooks';
import { parseSchemaBody, type SchemaColumn, type SchemaFormat } from '@core/document';
import { DATATYPES, editedFormat, serialize } from '@modeler/features/inspector/schemaFormats';
import { codeEditor as s } from '@modeler/features/inspector/styles';
import { Modal } from '@modeler/app/ui/Modal';
import { dialog as d } from '@modeler/app/ui/styles';

const SCRIPT_LANGUAGES = [
  { value: '', label: t('Engine default') },
  { value: 'python', label: t('Python') },
  { value: 'javascript', label: t('JavaScript') },
];

const GRAMMARS: Record<string, any> = {
  yaml: Prism.languages.yaml,
  python: Prism.languages.python,
  javascript: Prism.languages.javascript,
};

function highlight(code: string, language: string): string {
  const grammar = GRAMMARS[language];
  if (grammar) return Prism.highlight(code, grammar, language);
  return code.replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

export function CodeEditor({ attrDef }: { attrDef: AttributeSpec }) {
  const { value, commit, attributeName, element, modeler } = useAttributeState<string>(attrDef, (raw) => raw || '');
  const model = useInspectedModel();
  const languageAttr: string | undefined = attrDef.meta?.codeEditorLanguage;
  const [modalOpen, setModalOpen] = useState(false);
  const [modalValue, setModalValue] = useState(value);
  const [modalLanguage, setModalLanguage] = useState('');
  /** What was wrong as the modal opened, or kept Save from saving, until the text is right. */
  const [mistake, setMistake] = useState<MappingError>();

  const mistakeIn = (text: string) => (isYamlMappingProperty(attrDef) ? mappingError(text) : undefined);

  function showEditorModal() {
    setModalValue(value);
    setModalLanguage(languageAttr ? String(readAttribute(model, element, languageAttr) ?? '') : '');
    setMistake(mistakeIn(value));
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
  }

  function editModal(text: string) {
    setModalValue(text);
    if (mistake) setMistake(mistakeIn(text));
  }

  function saveModal() {
    const found = mistakeIn(modalValue);
    setMistake(found);
    if (found) return;
    // The code and its language are one save, so one undo takes back both.
    if (languageAttr) setAttributes(modeler.study, String(element.id), { [attributeName]: modalValue, [languageAttr]: modalLanguage });
    else commit(modalValue);
    setModalOpen(false);
  }

  const highlightLanguage = languageAttr ? modalLanguage : 'yaml';

  return (
    <>
      <Button className={s.openButton} onClick={showEditorModal}>
        <i className={ICONS.pencil} aria-hidden="true" />{' '}{t('Edit {name}', { name: attributeLabel(attrDef) })}
      </Button>
      <Modal
        isOpen={modalOpen}
        onClose={closeModal}
        title={t('Edit {name}', { name: attributeLabel(attrDef) })}
        size="xl"
        maximizable
        footer={(
          <>
            <Button className={d.secondaryBtn} onClick={closeModal}>{t('Cancel')}</Button>
            <Button className={d.primaryBtn} onClick={saveModal}>{t('Save')}</Button>
          </>
        )}
      >
        <div className={s.body}>
          <label className={s.label}>{t('Language')}</label>
          {languageAttr ? (
            <Select className="w-full" value={modalLanguage} onChange={(e) => setModalLanguage(e.target.value)}>
              {SCRIPT_LANGUAGES.map((lang) => (
                <option key={lang.value} value={lang.value}>{lang.label}</option>
              ))}
            </Select>
          ) : (
            <Select className="w-full" value="YAML" disabled>
              <option value="YAML">{t('YAML')}</option>
            </Select>
          )}
          <label className={`${s.label} mt-4`}>{t('Body')}</label>
          <div className={s.editorFrame}>
            <Editor
              value={modalValue}
              onValueChange={editModal}
              highlight={(code) => highlight(code, highlightLanguage)}
              padding={{ top: 6, right: 10, bottom: 6, left: 10 }}
              textareaClassName="focus:outline-none"
              className={s.editor}
            />
          </div>
          {mistake && (
            <p className={`${d.error} mt-2`} role="alert">
              {t('Line {line}: {reason}', mistake)}
              {/* The editor numbers no lines. */}
              <code className="block font-mono truncate">{modalValue.split('\n')[mistake.line - 1].trim()}</code>
            </p>
          )}
        </div>
      </Modal>
    </>
  );
}


export function SchemaEditor({ attrDef }: { attrDef: AttributeSpec }) {
  const { value, element } = useAttributeState<string>(attrDef, (raw) => raw || '');
  const model = useInspectedModel();
  const format = editedFormat(model.attribute(element, 'format'), value);
  if (format) return <ColumnEditor attrDef={attrDef} edited={format} />;
  return (
    <>
      <p className={s.note}>{t('Edited as text.')}</p>
      <CodeEditor attrDef={attrDef} />
    </>
  );
}

function ColumnEditor({ attrDef, edited }: { attrDef: AttributeSpec; edited: SchemaFormat }) {
  const { value, element, modeler } = useAttributeState<string>(attrDef, (raw) => raw || '');
  const [modalOpen, setModalOpen] = useState(false);
  const [columns, setColumns] = useState<SchemaColumn[]>([]);
  const [format, setFormat] = useState<SchemaFormat>(edited);
  const [showSource, setShowSource] = useState(false);

  function open() {
    setColumns(parseSchemaBody(value).columns);
    setFormat(edited);
    setShowSource(false);
    setModalOpen(true);
  }
  function close() { setModalOpen(false); }
  function save() {
    setAttributes(modeler.study, String(element.id), { format, body: serialize(columns, format) });
    setModalOpen(false);
  }

  function updateColumn(idx: number, patch: Partial<SchemaColumn>) {
    setColumns((cs) => cs.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  }
  function addColumn() {
    setColumns((cs) => [...cs, { name: '', datatype: 'string', description: '', required: false }]);
  }
  function removeColumn(idx: number) {
    setColumns((cs) => cs.filter((_, i) => i !== idx));
  }
  function moveColumn(idx: number, delta: number) {
    setColumns((cs) => {
      const next = [...cs];
      const target = idx + delta;
      if (target < 0 || target >= next.length) return cs;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }

  const sourcePreview = useMemo(() => serialize(columns, format), [columns, format]);

  return (
    <>
      <Button className={s.openButton} onClick={open}>
        <i className={ICONS.table} aria-hidden="true" />{' '}{t('Edit Columns')}
      </Button>
      <Modal
        isOpen={modalOpen}
        onClose={close}
        title={t('Edit Columns: {name}', { name: attributeLabel(attrDef) })}
        size="xl"
        maximizable
        footer={(
          <>
            <Button className={d.secondaryBtn} onClick={close}>{t('Cancel')}</Button>
            <Button className={d.primaryBtn} onClick={save}>{t('Save')}</Button>
          </>
        )}
      >
        <div className={s.body}>
          <div className={s.toolbar}>
            <div className={s.formats}>
              <label className={s.formatRadio}>
                <input type="radio" name="schema-format" value="csvw" checked={format === 'csvw'} onChange={() => setFormat('csvw')} className={s.radio} />
                {t('CSVW JSON-LD')}</label>
              <label className={s.formatRadio}>
                <input type="radio" name="schema-format" value="linkml" checked={format === 'linkml'} onChange={() => setFormat('linkml')} className={s.radio} />
                {t('LinkML YAML')}</label>
            </div>
            <button type="button" className={s.quietLink} onClick={() => setShowSource((v) => !v)}>
              {showSource ? t('Hide Source') : t('View Source')}
            </button>
          </div>

          {showSource ? (
            <pre className={s.source}>{sourcePreview}</pre>
          ) : (
            <div className={s.table}>
              <table className="w-full text-sm">
                <thead>
                  <tr className={s.head}>
                    <th className={`${s.headCell} w-8`}></th>
                    <th className={s.headCell}>{t('Name')}</th>
                    <th className={`${s.headCell} w-32`}>{t('Datatype')}</th>
                    <th className={s.headCell}>{t('Description')}</th>
                    <th className={`${s.headCell} w-14`}>{t('Req.')}</th>
                    <th className={`${s.headCell} w-24`}></th>
                  </tr>
                </thead>
                <tbody>
                  {columns.length === 0 ? (
                    <tr>
                      <td colSpan={6} className={s.empty}>{t('No columns yet.')}</td>
                    </tr>
                  ) : (
                    columns.map((c, idx) => (
                      <tr key={idx} className={s.row}>
                        <td className={`${s.cell} text-center text-xs text-ink-muted`}>{idx + 1}</td>
                        <td className={s.cell}>
                          <input
                            type="text"
                            value={c.name}
                            onChange={(e) => updateColumn(idx, { name: e.target.value })}
                            className={s.cellInput}
                            placeholder="column_name"
                          />
                        </td>
                        <td className={s.cell}>
                          <select
                            value={c.datatype}
                            onChange={(e) => updateColumn(idx, { datatype: e.target.value })}
                            className={s.cellInput}
                          >
                            {!DATATYPES.includes(c.datatype) && <option value={c.datatype}>{c.datatype}</option>}
                            {DATATYPES.map((dt) => (
                              <option key={dt} value={dt}>{dt}</option>
                            ))}
                          </select>
                        </td>
                        <td className={s.cell}>
                          <input
                            type="text"
                            value={c.description}
                            onChange={(e) => updateColumn(idx, { description: e.target.value })}
                            className={`${s.cellInput} font-sans`}
                            placeholder="(optional)"
                          />
                        </td>
                        <td className={`${s.cell} text-center`}>
                          <input
                            type="checkbox"
                            checked={c.required}
                            onChange={(e) => updateColumn(idx, { required: e.target.checked })}
                            className={s.radio}
                          />
                        </td>
                        <td className={`${s.cell} text-right whitespace-nowrap`}>
                          <button type="button" onClick={() => moveColumn(idx, -1)} disabled={idx === 0} title={t('Move Up')} aria-label={t('Move Up')} className={s.rowButton}>
                            <i className={ICONS.moveUp} aria-hidden="true" />
                          </button>
                          <button type="button" onClick={() => moveColumn(idx, 1)} disabled={idx === columns.length - 1} title={t('Move Down')} aria-label={t('Move Down')} className={s.rowButton}>
                            <i className={ICONS.moveDown} aria-hidden="true" />
                          </button>
                          <button type="button" onClick={() => removeColumn(idx)} title={t('Remove Column')} aria-label={t('Remove Column')} className={s.removeButton}>
                            <i className={ICONS.close} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <div className={s.tableFoot}>
                <button type="button" onClick={addColumn} className={s.addButton}>
                  <i className={ICONS.plus} aria-hidden="true" />
                  {t('Add Column')}</button>
              </div>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
