import type { Page } from '@playwright/test';
import { expect, test, withProfile } from './e2e';

import { embedStudyflowIntoPng, extractStudyflowFromPng } from '@core/document/png';
import { STORAGE_KEYS } from '@core/storage';

import { browseForDiagram, exampleText, fileTitle, gotoModeler, pastePng, readDownloadText, renameStudy, runPaletteCommand, setSelectedElementName, studyName, unsavedQuestion } from './utils';
import { runAppCommand } from './appCommands';

const DIAGRAM = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="sample-diagram" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Study_1" isExecutable="true">
    <bpmn:startEvent id="StartEvent_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Study_1">
      <bpmndi:BPMNShape id="StartEvent_1_di" bpmnElement="StartEvent_1">
        <dc:Bounds x="412" y="240" width="36" height="36" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
const DIAGRAM_B64 = Buffer.from(DIAGRAM, 'utf8').toString('base64');
/** A one-pixel PNG with a diagram embedded in it: opening reads the diagram, never the pixels. */
const ONE_PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const DIAGRAM_PNG_B64 = Buffer.from(embedStudyflowIntoPng(ONE_PIXEL_PNG, exampleText('choreography_demo'))).toString('base64');

/** `content` is base64 so the same fake disk can hold a text diagram or a real PNG. */
type FakeDisk = { name: string; content: string; lastModified: number; writes: number };

declare global {
  interface Window {
    __disk?: FakeDisk;
  }
}

/** Playwright cannot drive the native pickers, so they hand out one in-page file; everything below them is the app. */
async function installFakeDisk(page: Page, name: string, content: string): Promise<void> {
  await page.addInitScript(({ name, content }) => {
    const disk: FakeDisk = { name, content, lastModified: 1000, writes: 0 };
    window.__disk = disk;

    const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

    const makeHandle = (): any => ({
      kind: 'file',
      get name() { return disk.name; },
      async getFile() {
        return new File([bytes(disk.content)], disk.name, { lastModified: disk.lastModified });
      },
      async queryPermission() { return 'granted'; },
      async requestPermission() { return 'granted'; },
      async isSameEntry() { return false; },
      async createWritable() {
        const parts: BlobPart[] = [];
        return {
          async write(part: BlobPart) { parts.push(part); },
          async close() {
            const buffer = new Uint8Array(await new Blob(parts).arrayBuffer());
            disk.content = btoa(String.fromCharCode(...buffer));
            // As a real write does.
            disk.lastModified += 1000;
            disk.writes += 1;
          },
          async abort() { /* nothing to roll back */ },
        };
      },
    });

    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: async () => [makeHandle()],
    });
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async (options?: { suggestedName?: string }) => {
        disk.name = options?.suggestedName ?? disk.name;
        disk.content = '';
        return makeHandle();
      },
    });
  }, { name, content });
}

/** A real handle from the page's private file system, which survives a reload where the fake disk's does not. */
async function installKeptFile(page: Page, name: string, content: string): Promise<void> {
  await page.addInitScript(({ name, content }) => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: async () => {
        const handle = await (await navigator.storage.getDirectory()).getFileHandle(name, { create: true });
        if ((await handle.getFile()).size === 0) {
          const writable = await handle.createWritable();
          await writable.write(Uint8Array.from(atob(content), (c) => c.charCodeAt(0)));
          await writable.close();
        }
        return [handle];
      },
    });
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => { throw new DOMException('nowhere to save in this test', 'AbortError'); },
    });
  }, { name, content });
}

const disk = async (page: Page) => {
  const raw = await page.evaluate(() => ({ ...window.__disk! }));
  return { ...raw, text: Buffer.from(raw.content, 'base64').toString('utf8') };
};

/** The copy of the study this browser keeps. */
const copy = (page: Page) => page.evaluate((key) => localStorage.getItem(key) ?? '', STORAGE_KEYS.autosaveDiagram);

/** Opens another study over the one on the canvas, from a file that gives no handle. */
const openAnother = (page: Page) =>
  page.getByTestId('open-file-input').setInputFiles({ name: 'another.bpmn', mimeType: 'application/xml', buffer: Buffer.from(DIAGRAM) });

// A save's stamp is one `prov:activity` element on the study's root.
const stamps = (xml: string): number => (xml.match(/<prov:activity\b/g) ?? []).length;

test.describe('Saving back into the opened file', () => {
  test('an opened file takes every edit unsigned, a save signs it, a change underneath stops it, New lets it go, Save As links another', async ({ page }) => {
    await installFakeDisk(page, 'demo.bpmn', DIAGRAM_B64);
    await gotoModeler(page, { pickers: true });

    await browseForDiagram(page);

    const status = fileTitle(page);
    const writes = async () => (await disk(page)).writes;
    await expect(status).toContainText('demo.bpmn');
    await expect(status).toHaveAttribute('data-file-place', 'disk');
    await expect(status).toHaveAttribute('data-file-state', 'clean');
    // Opening alone writes nothing. Waited past the auto-save debounce: "not yet" and "never" look alike at zero.
    await page.waitForTimeout(1500);
    expect(await writes()).toBe(0);

    // A file that does not read is reported, and changes neither the canvas nor the linked file.
    await page.getByTestId('open-file-input').setInputFiles({ name: 'broken.bpmn', mimeType: 'application/xml', buffer: Buffer.from('<not bpmn') });
    await expect(page.getByTestId('notices').getByRole('alert')).toBeVisible();
    await expect(status).toContainText('demo.bpmn');
    await expect(page.locator('g[data-element-id="StartEvent_1"]')).toBeVisible();

    await renameStudy(page, 'renamed');
    await expect.poll(writes).toBe(1);
    await expect(status).toHaveAttribute('data-file-state', 'clean');
    expect((await disk(page)).text).toContain('renamed');
    // A stamp per edit burst would turn the trail into a keystroke log, so auto-save adds none.
    expect(stamps((await disk(page)).text)).toBe(0);

    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(writes).toBe(2);
    // A deliberate save is what the trail records.
    expect(stamps((await disk(page)).text)).toBe(1);
    // The linked file keeps its own format.
    expect((await disk(page)).text).toContain('<?xml');

    // The palette's Save writes even with nothing changed, and opens no dialog.
    await runPaletteCommand(page, /^Save demo\.bpmn/);
    await expect(page.getByTestId('save-dialog')).toHaveCount(0);
    await expect.poll(writes).toBe(3);

    // Something else writes the file: a git checkout, another editor, a sync client.
    await page.evaluate(() => {
      window.__disk!.content = btoa('clobbered by something else');
      window.__disk!.lastModified += 5000;
    });
    await renameStudy(page, 'second');
    await expect(status).toHaveAttribute('data-file-state', 'conflict');
    expect(await writes()).toBe(3);
    // The file card's save replaces what is on disk.
    await status.click();
    await page.getByTestId('file-card').getByRole('button', { name: 'Replace the File' }).click();
    await expect.poll(writes).toBe(4);
    const saved = await disk(page);
    expect(saved.text).toContain('second');

    // A new diagram is not that file, and must never be written over it.
    await runAppCommand(page, 'new');
    await page.getByTestId('new-diagram-blank').click();
    await expect(status).toHaveAttribute('data-file-place', 'browser');
    await expect(status).toContainText('Untitled');
    await page.waitForTimeout(1500);
    const after = await disk(page);
    expect(after.writes).toBe(saved.writes);
    expect(after.text).toBe(saved.text);

    // Save As links the file it writes, so the next edit goes there without asking.
    await runAppCommand(page, 'save-as');
    await expect(page.getByTestId('save-dialog')).toBeVisible();
    await page.getByTestId('export-format').selectOption('studyflow');
    await page.getByTestId('save-submit').click();
    await expect(status).toContainText('diagram.studyflow.yaml');
    await expect.poll(writes).toBe(5);
    expect((await disk(page)).text).toContain('schemas:');
    await renameStudy(page, 'placed');
    await expect.poll(writes).toBe(6);
    expect((await disk(page)).text).toContain('placed');

    // An edit auto-save has yet to write is written before another study opens, so nothing is asked.
    await renameStudy(page, 'at the last moment');
    await openAnother(page);
    await expect(status).toContainText('another.bpmn');
    expect((await disk(page)).text).toContain('at the last moment');

    // It takes every edit but a pasted image, so that is asked about.
    await browseForDiagram(page);
    await expect(studyName(page)).toHaveValue('at the last moment');
    await pastePng(page, 320, 160);
    await openAnother(page);
    await expect(unsavedQuestion(page)).toBeVisible();
  });

  test('an image link waits for an explicit save rather than re-rendering per edit', async ({ page }) => {
    await installFakeDisk(page, 'demo.studyflow.png', DIAGRAM_PNG_B64);
    await gotoModeler(page, { pickers: true });
    await browseForDiagram(page);
    await expect(page.getByTestId('file-status')).toContainText('demo.studyflow.png');

    await renameStudy(page, 'edited');

    // Writing a PNG means rasterizing the whole diagram; auto-save must not do that per edit burst.
    await page.waitForTimeout(1500);
    expect((await disk(page)).writes).toBe(0);
    await expect(page.getByTestId('file-status')).toHaveAttribute('data-file-state', 'dirty');

    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(async () => (await disk(page)).writes).toBe(1);
    // The stamp that save adds is in the file it wrote, so nothing is left unsaved.
    await expect(page.getByTestId('file-status')).toHaveAttribute('data-file-state', 'clean');

    // The next edit waits too, so another study asks first, and Save... writes it into the file.
    await renameStudy(page, 'edited again');
    await openAnother(page);
    const question = unsavedQuestion(page);
    await expect(question).toBeVisible();
    // The file changing on disk meanwhile brings no review: Save... would then write that version, not the edit.
    await page.evaluate(async () => {
      window.__disk!.lastModified += 1000;
      for (let look = 0; look < 3; look += 1) {
        window.dispatchEvent(new Event('focus'));
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    });
    await question.getByRole('button', { name: 'Save...' }).click();
    await expect(page.getByTestId('file-status')).toContainText('another.bpmn');
    const saved = await disk(page);
    expect([saved.writes, extractStudyflowFromPng(Buffer.from(saved.content, 'base64'))?.includes('edited again')]).toEqual([2, true]);

    // The file itself opened again over an edit: saved into it first, it opens with the edit.
    await browseForDiagram(page);
    await expect(studyName(page)).toHaveValue('edited again');
    await renameStudy(page, 'edited once more');
    await browseForDiagram(page);
    await question.getByRole('button', { name: 'Save...' }).click();
    await expect(question).toHaveCount(0);
    await expect(page.getByTestId('file-status')).toHaveAttribute('data-file-state', 'clean');
    await expect(studyName(page)).toHaveValue('edited once more');
  });

  test('a save by key carries what is still being typed, and leaves the field in focus', async ({ page }) => {
    // An image link, so no auto-save can write the text a moment later and hide a save that went without it.
    await installFakeDisk(page, 'demo.studyflow.png', DIAGRAM_PNG_B64);
    await gotoModeler(page, { pickers: true });
    await browseForDiagram(page);
    await expect(page.getByTestId('file-status')).toContainText('demo.studyflow.png');

    await setSelectedElementName(page, 'still typing');
    await page.keyboard.press('ControlOrMeta+s');

    await expect.poll(async () => (await disk(page)).writes).toBe(1);
    expect(extractStudyflowFromPng(Buffer.from((await disk(page)).content, 'base64'))).toContain('still typing');
    await expect(page.locator('[name="bpmn:name"]')).toBeFocused();
  });

  test('the file `studyflow ui` opens is saved back into, as the format it is, with no picker', async ({ page }) => {
    // Served as the desktop app serves a file: with its mtime, and a PUT that writes it.
    const writes: Buffer[] = [];
    await page.route('**/open/served.studyflow.png', async (route) => {
      if (route.request().method() === 'PUT') writes.push(route.request().postDataBuffer()!);
      await route.fulfill(route.request().method() === 'PUT'
        ? { status: 204, headers: { 'x-studyflow-modified': '2000' } }
        : { body: Buffer.from(DIAGRAM_PNG_B64, 'base64'), contentType: 'image/png', headers: { 'x-studyflow-modified': '1000' } });
    });
    await gotoModeler(page, { url: `/app?open=${encodeURIComponent('/open/served.studyflow.png')}` });
    await expect(page.getByTestId('file-status')).toContainText('served.studyflow.png');

    await renameStudy(page, 'edited');
    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => writes.length).toBe(1);
    expect(extractStudyflowFromPng(writes[0])).toContain('edited');
    // The address stays the way back to the file, which this browser keeps no handle of.
    await expect(page).toHaveURL(/open=/);
  });

  test('without a picker the modeler falls back to the file input and downloads, as the file it opened', async ({ page }) => {
    await gotoModeler(page);

    await runAppCommand(page, 'save-as');
    // Without a picker the button offers a download.
    await expect(page.getByTestId('save-submit')).toContainText(/download/i);
    await page.keyboard.press('Escape');

    const chooser = page.waitForEvent('filechooser');
    await browseForDiagram(page);
    await (await chooser).setFiles({
      name: 'fallback.bpmn',
      mimeType: 'application/xml',
      buffer: Buffer.from(DIAGRAM, 'utf8'),
    });

    // An `<input type=file>` yields bytes, never a handle, so a save downloads under the file's name and format.
    await expect(fileTitle(page)).toContainText('fallback.bpmn');
    await expect(fileTitle(page)).toHaveAttribute('data-file-place', 'copy');
    const download = page.waitForEvent('download');
    await renameStudy(page, 'downloaded');
    await page.keyboard.press('ControlOrMeta+s');
    expect((await download).suggestedFilename()).toBe('fallback.bpmn');

    // The download holds the study, so another opens without asking; an edit after one asks, and Save... downloads it.
    await openAnother(page);
    await expect(fileTitle(page)).toContainText('another.bpmn');
    await renameStudy(page, 'edited');
    const second = page.waitForEvent('download');
    await openAnother(page);
    await unsavedQuestion(page).getByRole('button', { name: 'Save...' }).click();
    expect(await readDownloadText(await second)).toContain('name="edited"');
    await expect(studyName(page)).toHaveValue('another');
  });
});

test.describe('A study with changes in no file', () => {
  test('is asked about before another opens in its place, once that one has been read: Cancel keeps it, Save... goes on when a file holds it, Don\'t Save lets it go', async ({ page }) => {
    await installFakeDisk(page, '', '');
    await gotoModeler(page, { pickers: true });
    const question = unsavedQuestion(page);
    await renameStudy(page, 'mine');

    // Nothing opens from a file that does not read, so there is nothing to ask.
    await page.getByTestId('open-file-input').setInputFiles({ name: 'broken.bpmn', mimeType: 'application/xml', buffer: Buffer.from('<not bpmn') });
    await expect(page.getByTestId('notices').getByRole('alert')).toBeVisible();
    await expect(question).toHaveCount(0);

    await openAnother(page);
    await expect(question).toContainText('mine has changes that are not saved in a file.');
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(question).toHaveCount(0);
    await expect(studyName(page)).toHaveValue('mine');

    // A picker closed with nothing chosen leaves the question up, to be answered again.
    await page.evaluate(() => {
      const pick = window.showSaveFilePicker;
      window.showSaveFilePicker = async () => { window.showSaveFilePicker = pick; throw new DOMException('closed', 'AbortError'); };
    });
    await openAnother(page);
    await question.getByRole('button', { name: 'Save...' }).click();
    expect((await disk(page)).writes).toBe(0);
    await question.getByRole('button', { name: 'Save...' }).click();
    await expect(studyName(page)).toHaveValue('another');
    await expect(question).toHaveCount(0);
    const saved = await disk(page);
    expect([saved.name, saved.text.includes('mine')]).toEqual(['mine.studyflow.yaml', true]);
    await expect(fileTitle(page), 'the file saved into is not this study\'s').toContainText('another.bpmn');

    await renameStudy(page, 'mine again');
    await openAnother(page);
    await question.getByRole('button', { name: 'Don\'t Save' }).click();
    await expect(studyName(page)).toHaveValue('another');
    expect((await disk(page)).writes).toBe(saved.writes);
  });
});

test.describe('A study opened from a link', () => {
  const LINK = `/app?from=docs&open=${encodeURIComponent('/linked/pilot.bpmn')}`;

  test('comes back from a reload with its edits, and its link asks before it replaces them', async ({ page }) => {
    const question = unsavedQuestion(page);
    const shown: number[] = [];
    // Served as the docs' examples are: a file with no way back into it.
    await page.route('**/linked/pilot.bpmn', async (route) => {
      shown.push(await page.getByTestId('modeler-ready').count());
      await route.fulfill({ body: DIAGRAM, contentType: 'application/xml' });
    });

    await gotoModeler(page, { url: LINK });
    await expect(studyName(page)).toHaveValue('pilot');
    expect(shown, 'the app shows with the study open').toEqual([0]);
    // At once, before auto-save would have kept a copy by itself: the study itself comes back.
    await page.reload();
    await expect(studyName(page)).toHaveValue('pilot');

    await renameStudy(page, 'mine');
    await expect.poll(() => copy(page)).toContain('mine');
    await page.reload();
    await expect(studyName(page)).toHaveValue('mine');
    // The copy is what comes back, so the address has let the link go, and it alone.
    await expect(page).toHaveURL(/\/app\?from=docs$/);

    // The copy brought back says it holds changes, so its study stands under the question, and Cancel is not asked again.
    await page.goto(LINK);
    await expect(question).toContainText('mine has changes that are not saved in a file.');
    await expect(studyName(page)).toHaveValue('mine');
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(page).toHaveURL(/\/app\?from=docs$/);
    await page.reload();
    await expect(studyName(page)).toHaveValue('mine');
    await expect(question).toHaveCount(0);

    await page.goto(LINK);
    await question.getByRole('button', { name: 'Don\'t Save' }).click();
    await expect(studyName(page)).toHaveValue('pilot');
    // Only looked at since: the address keeps the link, and neither it nor a reload asks.
    await expect(page).toHaveURL(/open=/);
    await expect.poll(() => copy(page)).toContain('pilot');
    await page.reload();
    await expect(studyName(page)).toHaveValue('pilot');
    await gotoModeler(page, { url: LINK });
    await expect(studyName(page)).toHaveValue('pilot');
    await expect(question).toHaveCount(0);
  });

  test('stays in the address where this browser keeps no copy to come back from', async ({ page }) => {
    await page.route('**/linked/pilot.bpmn', (route) => route.fulfill({ body: DIAGRAM, contentType: 'application/xml' }));
    await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ diagramAutoSave: 'off', showInspector: true })), STORAGE_KEYS.settings);
    await gotoModeler(page, { url: LINK });
    await expect(studyName(page)).toHaveValue('pilot');
    await expect(page).toHaveURL(/open=/);
  });
});

// The link is a file handle the page keeps and reads back, so each of these has a profile of its own (`withProfile`).
test.describe('A linked file, once the page is loaded again', () => {
  /** What the copy says of itself: whether it holds changes that are in no file. */
  const changed = (page: Page) => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEYS.autosaveChanged);
  const cameBack = async (page: Page): Promise<{ study: string; title: string; state: string | null }> => {
    await expect(page.getByTestId('modeler-ready')).toBeAttached({ timeout: 30_000 });
    // Waited past the reading of the kept link: "not yet" and "never" look the same at first.
    await page.waitForTimeout(1000);
    return { study: await studyName(page).inputValue(), title: (await fileTitle(page).textContent()) ?? '', state: await fileTitle(page).getAttribute('data-file-state') };
  };

  // The canvas comes back from this browser's copy, which says how it stood to the file; the kept link says which file.
  const CASES: [what: string, name: string, content: string, state: string][] = [
    ['is in step with the canvas when it took the edit', 'kept.bpmn', DIAGRAM_B64, 'clean'],
    ['is behind the canvas when it waits for a save, as an image does', 'kept.studyflow.png', DIAGRAM_PNG_B64, 'dirty'],
  ];
  for (const [what, name, content, state] of CASES) {
    withProfile(what, async ({ page }) => {
      await installKeptFile(page, name, content);
      await gotoModeler(page, { pickers: true });
      await browseForDiagram(page);
      await expect(fileTitle(page)).toContainText(name);

      await renameStudy(page, 'renamed');
      await expect.poll(() => copy(page)).toContain('renamed');
      await expect(fileTitle(page)).toHaveAttribute('data-file-state', state);
      // Reload only once the copy says how it stands, which it does last, after the link: as it is kept, and as a write lands.
      await expect.poll(() => changed(page)).toBe(String(state === 'dirty'));

      await page.reload();
      await expect(page.getByTestId('modeler-ready')).toBeAttached({ timeout: 30_000 });
      await expect(studyName(page)).toHaveValue('renamed');
      await expect(fileTitle(page)).toContainText(name);
      // Read once, on load: the file watch puts a wrong state right a moment later, which would hide it.
      expect(await fileTitle(page).getAttribute('data-file-state')).toBe(state);
    });
  }

  withProfile('is let go when the canvas did not come back with it, so no later study is saved into it', async ({ page }) => {
    // No copy is kept in this browser: a reload opens a new study, which is not that file's.
    await page.addInitScript((key) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify({ diagramAutoSave: 'off', showInspector: true }));
    }, STORAGE_KEYS.settings);
    await installKeptFile(page, 'kept.bpmn', DIAGRAM_B64);
    await gotoModeler(page, { pickers: true });
    await browseForDiagram(page);
    await expect(fileTitle(page)).toContainText('kept.bpmn');

    await page.reload();
    await expect(page.getByTestId('modeler-ready')).toBeAttached({ timeout: 30_000 });
    await expect(fileTitle(page)).toContainText('Untitled');

    // A copy kept from here on is of the new study, and a reload brings that study back alone.
    await runAppCommand(page, 'settings');
    await page.getByRole('combobox', { name: 'Auto-save' }).selectOption('local');
    await page.keyboard.press('Escape');
    await renameStudy(page, 'another');
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key) ?? '', STORAGE_KEYS.autosaveDiagram)).toContain('another');
    await page.reload();
    await expect(page.getByTestId('modeler-ready')).toBeAttached({ timeout: 30_000 });
    await expect(studyName(page)).toHaveValue('another');
    // Waited past the reading of the kept link: "not yet" and "never" look the same at first.
    await page.waitForTimeout(1000);
    await expect(fileTitle(page)).toContainText('Untitled');
    await expect(fileTitle(page)).toHaveAttribute('data-file-place', 'browser');
  });

  // The copy is kept a moment after linking: a reload in that moment gets the earlier copy, which the link is not for.
  withProfile('is not picked up over the study it was opened over, when the page is loaded again before a copy of its own is kept', async ({ page }) => {
    await installKeptFile(page, 'kept.bpmn', DIAGRAM_B64);
    await gotoModeler(page, { pickers: true });
    await renameStudy(page, 'earlier');
    await expect.poll(() => copy(page)).toContain('earlier');

    await browseForDiagram(page);
    await unsavedQuestion(page).getByRole('button', { name: 'Don\'t Save' }).click();
    await expect(fileTitle(page)).toContainText('kept.bpmn');
    await page.reload();

    // Under the file's name, the earlier study's next edit would be saved into the file.
    const back = await cameBack(page);
    expect(back.study === 'earlier' && back.title.includes('kept.bpmn'), `"${back.study}" came back in ${back.title}`).toBe(false);
  });

  withProfile('is let go when the copy that came back is not the one it was kept with, as when another tab kept its own', async ({ page }) => {
    await installKeptFile(page, 'kept.bpmn', DIAGRAM_B64);
    await gotoModeler(page, { pickers: true });
    await browseForDiagram(page);
    await expect(fileTitle(page)).toContainText('kept.bpmn');
    await renameStudy(page, 'renamed');
    await expect.poll(() => copy(page)).toContain('renamed');

    // Another study's copy takes this one's place: the two pages keep theirs under one key.
    const another = DIAGRAM.replace('<bpmn:process id="Study_1"', '<bpmn:process id="Study_1" name="another"');
    await page.evaluate(([key, xml]) => localStorage.setItem(key, xml), [STORAGE_KEYS.autosaveDiagram, another]);
    await page.reload();

    // That study is back, in no file: the link spoke of the other copy.
    const back = await cameBack(page);
    expect([back.study, back.title.includes('kept.bpmn')]).toEqual(['another', false]);
  });

  withProfile('does not come back saved over a study older than the file: an edit, a save, and the page loaded again at once', async ({ page }) => {
    await installKeptFile(page, 'kept.bpmn', DIAGRAM_B64);
    await gotoModeler(page, { pickers: true });
    await browseForDiagram(page);
    await expect(fileTitle(page)).toContainText('kept.bpmn');
    await renameStudy(page, 'first');
    await expect.poll(() => copy(page)).toContain('first');
    await expect(fileTitle(page)).toHaveAttribute('data-file-state', 'clean');

    // A read while the browser swaps the written file in finds none, so the poll reads again.
    await renameStudy(page, 'second');
    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => page.evaluate(async () => {
      try {
        return await (await (await (await navigator.storage.getDirectory()).getFileHandle('kept.bpmn')).getFile()).text();
      } catch {
        return '';
      }
    })).toContain('second');
    await page.reload();

    // An older study marked saved would be written over the file by its next edit.
    const back = await cameBack(page);
    expect(back.study === 'second' || back.state !== 'clean', `"${back.study}" came back in ${back.title}, ${back.state}`).toBe(true);
  });
});
