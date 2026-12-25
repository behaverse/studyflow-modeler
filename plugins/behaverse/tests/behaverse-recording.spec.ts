import { expect, test } from '@tests/e2e';

import { storageKey } from '@core/storage';
import { DATA_SERVER_URL } from '@plugins/behaverse/browser/dataServer';
import { runStudyflow } from '@tests/utils';

const STUDY = `id: behaverse-recording
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  flowElements:
    Start: { type: StartEvent, name: Welcome }
    End: { type: EndEvent }
    F1: Start -> End
`;

test('the last screen of a run saved to the server asks to keep the page open meanwhile, offers the answers when that takes long, and lets go once the server has them', async ({ page }) => {
  let take = (): void => undefined;
  const taken = new Promise<void>((resolve) => { take = resolve; });
  await page.route(`${DATA_SERVER_URL}/**`, async (route) => {
    // The server is slow to take the run's end.
    if (route.request().method() === 'PATCH') await taken;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ _id: 's1' }) });
  });
  await page.addInitScript((key) => localStorage.setItem(key, '1'), storageKey('record-events'));
  await page.clock.install();
  await runStudyflow(page, 'behaverse-recording', STUDY);
  await page.getByRole('button', { name: 'Begin' }).click();

  const said = page.getByRole('status');
  const offer = page.getByRole('button', { name: /download/i });
  await expect(said).toContainText('Saving your responses. Please keep this page open.');
  await expect(offer).toHaveCount(0);
  await page.clock.fastForward(10_000);
  await expect(offer).toHaveText('Download Your Responses');
  take();
  await expect(said).toContainText('You can close this page now.');
  await expect(offer).toHaveCount(0);
});
