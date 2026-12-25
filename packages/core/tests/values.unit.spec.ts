import { expect, test } from '@playwright/test';

import { planChecks } from '@core/checks';
import { checkValues } from '@core/checks/values';
import type { Value } from '@core/model/index';
import { studyModel } from '@tests/schemas';

const study = (gateway: string, task: string): string => `id: choices
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
S:
  type: Process
  flowElements:
    Arm:
      type: ExclusiveGateway
      extensionElements:
        - type: cognitive:RandomGateway
${gateway}
    Play:
      type: Task
      extensionElements:
        - type: cognitive:CognitiveTask
${task}
`;

test('an attribute holds a value of its type', () => {
  const CASES: [string, string, string, string[]][] = [
    ['listed values', '          algorithm: block', '          platform: jsPsych', []],
    ['a misspelled algorithm', '          algorithm: blocks', '          platform: jsPsych', ['"Arm" has algorithm: "blocks", which cognitive:AllocationAlgorithmEnum does not list (simple, block, minimization, alternation)']],
    ['a platform the list lacks, which the attribute takes as text', '          algorithm: simple', '          platform: My own engine', []],
    ['a placeholder, read at run time', '          algorithm: "{how}"', '          platform: jsPsych', []],
    ['a block size in words', '          algorithm: block\n          blockSize: four', '          platform: jsPsych', ['"Arm" has blockSize: "four", which is not a whole number']],
  ];
  for (const [label, gateway, task, says] of CASES) {
    const issues = checkValues(studyModel(study(gateway, task)));
    expect(issues.map((issue) => issue.message), label).toEqual(says);
    issues.forEach((issue) => expect(issue.severity, label).toBe('error'));
  }
});

/** `text` in every place the core vocabulary takes YAML. */
const texts = (text: string): string => `id: texts
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
S:
  type: Process
  flowElements:
    Start: { type: StartEvent }
    Trials: { type: studyflow:Parameters, values: ${JSON.stringify(text)} }
    Columns: { type: studyflow:Schema, body: ${JSON.stringify(text)} }
    Fit:
      type: ServiceTask
      implementation: python://mypkg.fit
      additionalArguments: ${JSON.stringify(text)}
      dataInputAssociations: [{ sourceRef: Trials }]
    End: { type: EndEvent }
    F1: Start -> Fit
    F2: Fit -> End
`;

test('values and arguments are a YAML mapping, or the line to change and why; a schema may be a path or a URL', () => {
  const PAIR = 'expected "name: value", with a space after the colon';
  const UNFIT = 'check the quotes, line breaks and indentation, or put the whole value in quotes';
  const INSIDE = 'check the commas, colons, quotes and brackets';
  const SIGN = 'a value that begins with ">", "|", "*" or "!" needs quotes';
  const NO_QUOTE = 'the closing quote is missing';
  const BACKSLASH = 'in double quotes, write \\\\ for a backslash';
  const CASES: [label: string, text: string, line?: number, reason?: string][] = [
    ['a mapping', 'repetitions: 3'],
    ['no text', ''],
    ['a comment alone', '# to be decided'],
    ['placeholders, a comment, quotes and lines of text', 'limit: {limit}\nprompt: "Press: {key}" # one key\ntext: |\n  Press: now\n  - or never'],
    ['two lines run together', 'repetitions: 3\nrandomize_order: truechoices:\n  - f', 2, UNFIT],
    ['a colon in an unquoted text', 'prompt: Press: now', 1, UNFIT],
    ['an apostrophe in single quotes', "prompt: 'Don't press'", 1, UNFIT],
    ['a line of a list entry too far left', 'trials:\n  - side: left\n   limit: 3', 3, UNFIT],
    ['no space after a colon', 'limit: 3\nkeys:[f, j]\nprompt: Go', 2, PAIR],
    ['no space after a colon, further in', 'data:\n  side: left\n  limit:3\nprompt: Go\n', 3, PAIR],
    ['no space after a quoted name', '"limit": 3\n"prompt":"Go"', 2, PAIR],
    ['the first line further in than the rest', '  limit: 3\nprompt: Go', 2, 'expected "name: value", indented like the others'],
    ['a quote left open', 'prompt: "Press F\nchoices: [f, j]\nlimit: 3\n', 1, NO_QUOTE],
    ['a quote left open before other quotes', "limit: 3\nprompt: 'Press F\nchoices: ['f', 'j']\n", 2, NO_QUOTE],
    ['a quote left open in a list', 'limit: 3\nchoices:\n  - "f\n  - "j"\n', 3, NO_QUOTE],
    ['quotes inside a quoted text over lines', 'content: "Welcome.\n\nPress "f" or "j"."\nlimit: 3\n', 3, PAIR],
    ['a bracket left open', 'limit: 3\nchoices: [f, j\n\nprompt: Go\n', 2, INSIDE],
    ['a bracket left open at the end', 'limit: 3\nchoices: [f, j\n', 2, 'the closing bracket is missing'],
    ['a mistake inside brackets', '{\n  "limit": 3,\n  "choices": ["f" "j"],\n  "prompt": "Go"\n}\n', 3, INSIDE],
    ['two commas', 'choices: [f,, j]', 1, INSIDE],
    ['a quote left open inside brackets', '{\n  "limit": 3,\n  "prompt": "Go,\n  "side": "left"\n}\n', 3, NO_QUOTE],
    ['a quote left open in a list in brackets', 'choices: [\n  "f,\n  "j",\n  "k"\n]\n', 2, NO_QUOTE],
    ['a name written twice', 'limit: 3\nprompt: Go\nlimit: 4', 3, 'the same name is used twice'],
    ['a second text', 'limit: 3\n---\nprompt: Go\nchoices: [f, j]\n', 2, 'a line of "---" or "..." ends the text; remove it'],
    ['a tab', 'data:\n\tside: left', 2, 'use spaces at the start of the line, not a tab'],
    ['arrows', 'limit: 3\nstimulus: >><>>', 2, SIGN],
    ['bold text', 'content: **Welcome** to the study\nlimit: 3', 1, SIGN],
    ['a star', 'limit: 3\nkey: *', 2, SIGN],
    ['a picture', 'content: ![A cross](cross.png)\nlimit: 3', 1, SIGN],
    ['a regular expression', 'keys: "\\d"', 1, BACKSLASH],
    ['a path', 'folder: "C:\\Users"', 1, BACKSLASH],
    ['a list', '# two keys\n- f\n- j', 2, 'expected "name: value", but found a list'],
    ['a bare word', 'flanker', 1, PAIR],
    ['a date', '2026-12-25', 1, PAIR],
  ];
  for (const [label, text, line, reason] of CASES) {
    const issues = planChecks(studyModel(texts(text)));
    expect(issues, label).toEqual(line === undefined ? [] : [['Trials', 'values'], ['Fit', 'additionalArguments']].map(([id, attribute]) => ({
      severity: 'error',
      elementId: id,
      message: `"${id}" has a YAML mistake on line ${line} of its ${attribute}: ${reason}`,
    })));
  }

  // An AI may set data in place of a text: it is judged as the text a save writes.
  const HELD: [value: Value | undefined, reason?: string][] = [
    [undefined], [null], [{ limit: 3 }], [['f', 'j'], 'expected "name: value", but found a list'], [3, PAIR],
  ];
  for (const [value, reason] of HELD) {
    const model = studyModel(texts(''));
    model.setAttribute(model.get('Trials')!, 'values', value);
    const says = reason ? [`"Trials" has a YAML mistake on line 1 of its values: ${reason}`] : [];
    expect(planChecks(model).map((issue) => issue.message), JSON.stringify(value)).toEqual(says);
  }
});
