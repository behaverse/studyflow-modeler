import { expect, test } from '@playwright/test';

import { validateImplementations } from '@runner/nodes/implementationRef';
import { parseStudyflow } from '@runner/studyflow';
import { freshMetamodel } from '@tests/schemas';

test('a malformed implementation reference fails validation before the run starts; a well-formed one raises nothing, whatever its scheme', async () => {
  const study = (implementation: string) => parseStudyflow(`id: refs
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: bpmn:Process
  flowElements:
    Step:
      type: bpmn:ServiceTask
      implementation: ${implementation}
`, freshMetamodel());

  // No `severity`: an error, which keeps the run from starting (a warning would let it proceed).
  expect(validateImplementations(await study('python:/oops'))).toEqual([
    { nodeId: 'Step', message: expect.stringMatching(/implementation/i) },
  ]);
  // The runner that claims a scheme is found at run time, so no scheme is unknown here.
  expect(validateImplementations(await study('shell://say'))).toEqual([]);
});
