import type { Page, Request } from '@playwright/test';
import { expect, test } from '@tests/e2e';

import { STORAGE_KEYS } from '@core/storage';
import { gotoModeler, renameStudy } from '@tests/utils';
import { runAppCommand } from '@tests/appCommands';

/** Against a stand-in for the server, whose sign-in window hands the page a key. */

const SERVER = 'https://api.behaverse.org';
const KEY = 'test-key-not-real';
const EMAIL = 'tester@example.org';

async function openAccount(page: Page) {
  await runAppCommand(page, 'settings');
  const settings = page.getByTestId('settings-view');
  await settings.getByRole('navigation').getByRole('button', { name: 'Behaverse' }).click();
  return settings;
}

async function openCloudSave(page: Page) {
  await runAppCommand(page, 'save-as');
  const dialog = page.getByTestId('save-dialog');
  await dialog.getByTestId('save-to-cloud').click();
  return dialog;
}

test('signed in from Settings, a study is published to the Behaverse server with the key the sign-in handed back, which signing out forgets, and keeps the name it was published under', async ({ context, page }) => {
  const published: Request[] = [];
  // Every request to the server meets the stand-in, popups' included; nothing leaves the machine.
  await context.route(`${SERVER}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    // Once Google is done with it, the sign-in window hands its opener the account's key and email.
    if (pathname === '/v1/auth/google/login') {
      const login = JSON.stringify({ type: 'behaverse:login', api_key: KEY, email: EMAIL });
      return route.fulfill({ contentType: 'text/html', body: `<script>window.opener.postMessage(${login}, '*');</script>` });
    }
    if (pathname.endsWith('/studyflow')) {
      published.push(route.request());
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ study_name: 'pilot-study', studyflow_id: 's1' }) });
    }
    return route.abort();
  });
  await gotoModeler(page);
  await renameStudy(page, 'Pilot study');

  let settings = await openAccount(page);
  await expect(settings).toContainText('Guest');
  const popup = page.waitForEvent('popup');
  await settings.getByRole('button', { name: 'Login with Google' }).click();
  const login = await popup;
  await expect(settings).toContainText(`Signed in as ${EMAIL}`);
  // The page closes the sign-in window once it has the key.
  await expect.poll(() => login.isClosed()).toBe(true);
  await page.keyboard.press('Escape');

  let dialog = await openCloudSave(page);
  await expect(dialog.getByLabel('Behaverse API key')).toHaveValue(KEY);
  // Not sent: the server would refuse its runs' events under this name.
  await dialog.getByLabel('Study name').fill('Pilot study');
  await dialog.getByTestId('save-submit').click();
  await dialog.getByLabel('Study name').fill('pilot-study');
  await dialog.getByTestId('save-submit').click();
  await expect(dialog).toContainText('Published as pilot-study. Save the file too');

  // The server got the study as BPMN XML, under the name given, with the key.
  expect(published).toHaveLength(1);
  expect(published[0].method()).toBe('POST');
  expect(published[0].url()).toBe(`${SERVER}/v1/studies/pilot-study/studyflow`);
  expect(await published[0].allHeaders()).toMatchObject({ authorization: `Bearer ${KEY}`, 'content-type': 'text/xml' });
  expect(published[0].postData()).toMatch(/^<\?xml[\s\S]*definitions[\s\S]*name="Pilot study"/);
  await page.keyboard.press('Escape');

  settings = await openAccount(page);
  await settings.getByRole('button', { name: 'Sign out' }).click();
  await expect(settings).toContainText('Guest');
  await page.keyboard.press('Escape');
  dialog = await openCloudSave(page);
  await expect(dialog.getByLabel('Behaverse API key')).toHaveValue('');
  await expect(dialog.getByLabel('Study name')).toHaveValue('pilot-study');
});

test('the account\'s page and the server to save to are the plugin\'s: off with it, and back as it is switched on', async ({ page }) => {
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify({ disabledSchemas: ['behaverse'] }));
  }, STORAGE_KEYS.settings);
  await gotoModeler(page);
  await runAppCommand(page, 'save-as');
  await expect(page.getByTestId('save-dialog')).toBeVisible();
  await expect(page.getByTestId('save-to-cloud')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await runAppCommand(page, 'settings');
  const pages = page.getByTestId('settings-view').getByRole('navigation');
  await pages.getByRole('button', { name: 'Advanced' }).click();
  await expect(pages.getByRole('button', { name: 'Behaverse' })).toHaveCount(0);
  await page.getByRole('switch', { name: 'behaverse', exact: true }).click();
  await expect(pages.getByRole('button', { name: 'Behaverse' })).toBeVisible();
  await page.keyboard.press('Escape');
  await openCloudSave(page);
});
