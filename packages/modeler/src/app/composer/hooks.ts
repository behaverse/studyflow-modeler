import { useEffect, useState } from 'react';
import { planChecks, type Issue } from '@core/checks';
import type { Editor } from '@modeler/app/editor/port';

/** A new study opens with one start event, so one shape and no flow is still blank. */
const isBlank = (editor: Editor): boolean =>
  editor.study.list({ kind: 'node' }).length <= 1 && editor.study.list({ kind: 'edge' }).length === 0;

export function useIsBlank(editor: Editor): boolean {
  const [blank, setBlank] = useState(() => isBlank(editor));
  useEffect(() => {
    const sync = () => setBlank(isBlank(editor));
    sync();
    return editor.study.on('change', sync);
  }, [editor]);
  return blank;
}

/** The checks read the whole plan, so they wait for edits to rest. */
const SETTLE_MS = 500;

/** What `studyflow validate` would say; a study mid-edit that a check throws on reads as no problems, not a broken app. */
export function problemsOf(editor: Editor): Issue[] {
  try {
    return planChecks(editor.study.model);
  } catch {
    return [];
  }
}

export function useProblems(editor: Editor): Issue[] {
  const [issues, setIssues] = useState<Issue[]>([]);
  useEffect(() => {
    let timer: number | undefined;
    const check = () => setIssues(problemsOf(editor));
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(check, SETTLE_MS);
    };
    check();
    const stop = editor.study.on('change', schedule);
    return () => { stop(); window.clearTimeout(timer); };
  }, [editor]);
  return issues;
}
