import fs from 'node:fs';

import { expect, test } from '@tests/e2e';

import { runStudyflow } from '@tests/utils';

/** Its second consent, declined, stops a run that already holds an answer; agreed to, it leads to an end that redirects. */
const STUDY = `id: runner-answers
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  flowElements:
    Start: { type: StartEvent, name: Welcome }
    First: { type: Task, name: First part }
    Second:
      type: SubProcess
      name: Second part
      flowElements:
        Again: { type: StartEvent, name: Second consent, consentFormUri: /consent.txt }
        Agreed: { type: EndEvent }
        S1: Again -> Agreed
    End: { type: EndEvent, redirectTo: https://example.org/finish }
    F1: Start -> First
    F2: First -> Second
    F3: Second -> End
`;

const ONLY_HERE = 'Your responses are only on this page. If you close it, they are lost.';

test('answers sent nowhere are the last screen\'s to download, stopped or complete: until then it does not say the page can be closed, the browser asks before it is, and a redirect waits', async ({ page }) => {
  await page.route('**/consent.txt', (route) => route.fulfill({ contentType: 'text/plain', body: 'You agree to participate.' }));
  await page.route('https://example.org/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Elsewhere</h1>' }));
  // The page is closed as a person closes it, who then answers the browser's question with "stay".
  let asked = 0;
  page.on('dialog', (dialog) => { asked += 1; void dialog.dismiss(); });
  const close = () => page.close({ runBeforeUnload: true });
  await page.clock.install();

  await runStudyflow(page, 'runner-answers', STUDY);
  await page.getByRole('button', { name: 'Begin' }).click();
  await close();
  await expect.poll(() => asked).toBe(1);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Decline' }).click();

  const stopped = page.getByRole('alert');
  await expect(stopped.getByRole('paragraph')).toHaveText(['The study has ended', ONLY_HERE]);
  await stopped.getByRole('button', { name: 'Download Your Responses' }).click();
  await expect(stopped.getByRole('paragraph')).toHaveText(['The study has ended', 'You can close this page now.']);

  // They are in a file now, so leaving the page for the next run asks nothing.
  await page.goto('/run/?diagram=runner-answers');
  await page.getByRole('button', { name: 'Begin' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'I Consent' }).click();

  const said = page.getByRole('status');
  await expect(said).toHaveText(`Thank you for participating. ${ONLY_HERE}`);
  await close();
  await expect.poll(() => asked).toBe(2);
  await page.clock.pauseAt(Date.now() + 10_000);
  await expect(page.getByText(/We will send you back/)).toHaveCount(0);
  const leave = page.getByRole('button', { name: 'Complete' });
  await expect(leave).toHaveCount(0);

  const download = page.waitForEvent('download');
  // Twice, as some people press: the button that leaves shows up under the pointer.
  await page.getByRole('button', { name: 'Download Your Responses' }).dblclick();
  const events: { event: string; id?: string }[] = fs.readFileSync(await (await download).path(), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  expect(events.filter(({ event }) => event === 'executed').map(({ id }) => id)).toEqual(expect.arrayContaining(['First', 'End']));
  await expect(said).toHaveText('Thank you for participating.');
  await expect(page.getByRole('button', { name: 'Download Again' })).toBeVisible();
  await expect(page.getByText('We will send you back in 5s to https://example.org/finish')).toBeVisible();
  await expect(leave).toBeDisabled();
  // A second at a time, as each sets the next.
  await expect(async () => {
    await page.clock.fastForward(1_000);
    await expect(page.getByRole('heading', { name: 'Elsewhere' })).toBeVisible({ timeout: 100 });
  }).toPass();
  expect(asked).toBe(2);
});

/** Runs that no end event's screen closes: what Logs says of each, and what follows its only step. */
const UNCLOSED: [logs: string, next: string][] = [
  // No end event.
  ['Finished', ''],
  // A gateway with no flow to take.
  ['Failed', `
    Gate: { type: ExclusiveGateway }
    End: { type: EndEvent }
    F2: Only -> Gate
    F3: { type: SequenceFlow, sourceRef: Gate, targetRef: End, conditionExpression: 1 > 2 }`],
];

test('a run that fails or has no end event does not leave its last step up: it says that the study has ended, and offers the answers', async ({ page }) => {
  for (const [logs, next] of UNCLOSED) {
    await runStudyflow(page, 'runner-unclosed', `id: runner-unclosed
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  flowElements:
    Start: { type: StartEvent, name: Welcome }
    Only: { type: Task, name: Only step }
    F1: Start -> Only${next}
`);
    await page.getByRole('button', { name: 'Begin' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByTestId('runner-where')).toHaveText(logs);
    const last = page.getByRole('alert');
    await expect(last.getByRole('paragraph'), logs).toHaveText(['The study has ended', ONLY_HERE]);
    await expect(last.getByRole('button'), logs).toHaveText('Download Your Responses');
    await expect(page.getByRole('button', { name: 'Continue' }), logs).toHaveCount(0);
  }
});
