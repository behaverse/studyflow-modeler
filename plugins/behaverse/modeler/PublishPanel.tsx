import { useState, type FormEvent } from 'react';
import { Button, Description, Field, Input, Label } from '@headlessui/react';
import { useModeler } from '@modeler/app/useModeler';
import { saveDialog as s } from '@modeler/app/export/styles';
import { dialog as d } from '@modeler/app/ui/styles';
import { API_DOCS, getApiKey, publishedNameOf } from '@plugins/behaverse/account';
import { publishStudy } from '@plugins/behaverse/modeler/publish';

export function PublishPanel() {
  const modeler = useModeler();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function publish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const name = String(form.get('study_name') || '');
    setBusy(true);
    setError(null);
    setStatus('Publishing...');
    try {
      await publishStudy(modeler, name, String(form.get('api_key') || ''));
      setStatus(`Published as ${name}. Save the file too: runs are saved under the name in it.`);
    } catch (err: any) {
      console.error(err);
      setStatus(null);
      setError(err?.message || 'Publishing failed. Check the study name and your connection, then retry.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={publish}>
      <div className={s.fields}>
        <Field>
          <Label className={d.label}>Study name</Label>
          {/* The server takes a study of any name, but a run's events only under one like this. */}
          <Input
            name="study_name"
            required
            pattern="[a-z0-9\-]{1,32}"
            className={d.input}
            placeholder="my-study"
            defaultValue={publishedNameOf(modeler.study.model)}
          />
          <Description className={d.helpText}>Lower-case letters, numbers, and hyphens only, 32 at most.</Description>
        </Field>
        <Field>
          <Label className={d.label}>Behaverse API key</Label>
          <Input name="api_key" type="password" className={d.input} placeholder="Paste your key" defaultValue={getApiKey() ?? ''} />
          <Description className={d.helpText}>
            From Settings, Behaverse, or the <a className={d.bodyLink} href={API_DOCS} target="_blank" rel="noreferrer">API docs</a>.
          </Description>
        </Field>
      </div>

      <div className={`${d.footer} justify-end`}>
        <Button type="submit" disabled={busy} data-testid="save-submit" className={s.primaryBtn}>
          {busy ? 'Working...' : 'Publish'}
        </Button>
      </div>
      {status && <p className={s.status}>{status}</p>}
      {error && <p className={s.error}>{error}</p>}
    </form>
  );
}
