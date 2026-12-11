import type { Page } from '@playwright/test';
import { expect, test, withProfile } from './e2e';

import { embedStudyflowIntoPng, extractStudyflowFromPng } from '@core/document/png';
import { STORAGE_KEYS } from '@core/storage';

import { browseForDiagram, exampleText, fileTitle, gotoModeler, renameStudy, runPaletteCommand, setSelectedElementName, studyName } from './utils';
import { runAppCommand } from './appCommands';

/** A BPMN file of one start event. */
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

/**
 * One file, in the page, behind a handle that behaves like the real thing. Playwright cannot drive
 * the native pickers, so the pickers are replaced, and everything below them is the app.
 */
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
            // Every commit moves the timestamp, as a real write does.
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

/**
 * One file of the page's own private file system behind the open picker: a real handle, which the browser keeps across
 * a reload, where the fake disk's is an object no reload survives.
 */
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

/** The disk as the test reads it: bytes decoded back to text, plus the raw base64 for byte checks. */
const disk = async (page: Page) => {
  const raw = await page.evaluate(() => ({ ...window.__disk! }));
  return { ...raw, text: Buffer.from(raw.content, 'base64').toString('utf8') };
};


// Document stamps are `prov:Activity` records on the study's root, one element each in the XML.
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
    // Opening alone writes nothing: the file is only touched once the diagram changes. Waited out
    // past the auto-save debounce, because "not yet" and "never" look identical at zero.
    await page.waitForTimeout(1500);
    expect(await writes()).toBe(0);

    // A file that does not read is said, and leaves the canvas and the file it saves into as they were.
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
    // Saving deliberately is a person saying they changed this, and that is what gets recorded.
    expect(stamps((await disk(page)).text)).toBe(1);
    // The linked file keeps its own format.
    expect((await disk(page)).text).toContain('<?xml');

    // The palette's Save is the same explicit save, written with nothing changed since, and no dialog.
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
    // The file card is the way out: its save is the explicit one, which replaces what is on disk.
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

    // Save As... is how the dialog is reached: it saves to a file the user places, and links it, so
    // the next edit goes there without asking again.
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
    // The desktop app's server (packages/desktop/serve.ts): the file with its mtime, and a PUT that writes it.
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
  });

  test('without a picker the modeler falls back to the file input and downloads, as the file it opened', async ({ page }) => {
    await gotoModeler(page);

    await runAppCommand(page, 'save-as');
    // Same destination, different mechanism: the button offers a download, not a place to put it.
    await expect(page.getByTestId('save-submit')).toContainText(/download/i);
    await page.keyboard.press('Escape');

    const chooser = page.waitForEvent('filechooser');
    await browseForDiagram(page);
    await (await chooser).setFiles({
      name: 'fallback.bpmn',
      mimeType: 'application/xml',
      buffer: Buffer.from(DIAGRAM, 'utf8'),
    });

    // An `<input type=file>` yields bytes, never a handle, so there is nothing to save back into,
    // but a save still lands as that file: its name, its format.
    await expect(fileTitle(page)).toContainText('fallback.bpmn');
    await expect(fileTitle(page)).toHaveAttribute('data-file-place', 'copy');
    const download = page.waitForEvent('download');
    await page.keyboard.press('ControlOrMeta+s');
    expect((await download).suggestedFilename()).toBe('fallback.bpmn');
  });
});

// The link is a file handle the page keeps and reads back, so each of these has a profile of its own (`withProfile`).
test.describe('A linked file, once the page is loaded again', () => {
  /** The copy of the study this browser keeps. */
  const copy = (page: Page) => page.evaluate((key) => localStorage.getItem(key) ?? '', STORAGE_KEYS.autosaveDiagram);
  /** The link the page keeps for its next load, as IndexedDB holds it (`app/diagram/handleStore.ts`): how it says the file stands. */
  const keptLink = (page: Page) => page.evaluate(() => new Promise<{ dirty: boolean } | undefined>((resolve) => {
    const opening = indexedDB.open('studyflow-modeler');
    opening.onerror = () => resolve(undefined);
    opening.onsuccess = () => {
      const reading = opening.result.transaction('file-links').objectStore('file-links').get('current-diagram');
      reading.onsuccess = () => resolve(reading.result && { dirty: reading.result.dirty });
      reading.onerror = () => resolve(undefined);
    };
  }));
  /** What came back after a reload, read once the kept link has been: the study's name, the file the nav bar names, how it stands. */
  const cameBack = async (page: Page): Promise<{ study: string; title: string; state: string | null }> => {
    await expect(page.getByTestId('modeler-ready')).toBeAttached({ timeout: 30_000 });
    // Waited out past the reading of the kept link, because "not yet" and "never" look the same at first.
    await page.waitForTimeout(1000);
    return { study: await studyName(page).inputValue(), title: (await fileTitle(page).textContent()) ?? '', state: await fileTitle(page).getAttribute('data-file-state') };
  };

  // [what the link says then, the file, its bytes, the link's state]: the canvas comes back from the copy in this
  // browser, and the link says how the file stands to it.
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
      // The link is kept with the copy, and again as a write into the file lands: the page goes once it says so.
      await expect.poll(() => keptLink(page)).toEqual({ dirty: state === 'dirty' });

      await page.reload();
      await expect(page.getByTestId('modeler-ready')).toBeAttached({ timeout: 30_000 });
      await expect(studyName(page)).toHaveValue('renamed');
      await expect(fileTitle(page)).toContainText(name);
      // Read once, as the link comes back: a wrong state is put right a moment later by the watch on the file, which
      // reads the file again, and until then the nav bar says the file changed underneath.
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
    // Waited out past the reading of the kept link, because "not yet" and "never" look the same at first.
    await page.waitForTimeout(1000);
    await expect(fileTitle(page)).toContainText('Untitled');
    await expect(fileTitle(page)).toHaveAttribute('data-file-place', 'browser');
  });

  // The copy is kept a moment after the file is linked or written. A page loaded again in that moment gets back the
  // copy kept before, and the link is picked up only with the copy it speaks of.
  withProfile('is not picked up over the study it was opened over, when the page is loaded again before a copy of its own is kept', async ({ page }) => {
    await installKeptFile(page, 'kept.bpmn', DIAGRAM_B64);
    await gotoModeler(page, { pickers: true });
    // A study of this browser's, with its copy kept.
    await renameStudy(page, 'earlier');
    await expect.poll(() => copy(page)).toContain('earlier');

    // The file opened over it, and the page loaded again at once.
    await browseForDiagram(page);
    await expect(fileTitle(page)).toContainText('kept.bpmn');
    await page.reload();

    // The earlier study is not under the file's name, where its next edit would be saved into the file.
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

    // The save puts the edit in the file at once. The browser swaps a written file in as the write closes, and a read in
    // that instant finds none, so the poll reads again.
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

    // Either the study the file holds is back, or the link does not say the file is in step with what is: an older
    // study marked saved would be written over the file by its next edit.
    const back = await cameBack(page);
    expect(back.study === 'second' || back.state !== 'clean', `"${back.study}" came back in ${back.title}, ${back.state}`).toBe(true);
  });
});
