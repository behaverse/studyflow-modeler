/** What a view reads off the editor's study, as it changes: each hook subscribes to the study and reads the value from it. */

import { useCallback, useSyncExternalStore } from 'react';
import type { Metamodel } from '@core/model/metamodel';
import type { Editor } from '@modeler/editor/port';

/**
 * The metamodel the study is read with: another one once a skill is turned on, which reads the study again with more
 * schemas. `undefined` while there is no editor yet.
 */
export function useMetamodel(editor: Editor | undefined): Metamodel | undefined {
  const subscribe = useCallback((onChange: () => void) => editor?.study.on('change', onChange) ?? (() => {}), [editor]);
  return useSyncExternalStore(subscribe, () => editor?.study.model.metamodel);
}
