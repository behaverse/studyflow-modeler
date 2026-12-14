import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, type Download, type Locator, type Page } from '@playwright/test';

import { studyToXml } from '@core/document';
import { diagramHandoffKey, STORAGE_KEYS, type DiagramHandoffEnvelope } from '@core/storage';

const PLUGINS_DIR = path.join(process.cwd(), 'plugins');

/**
 * Every shipped example by name: its file less `.studyflow.yaml`. The name is also its gallery card's test id.
 */
const examplePaths = new Map<string, string>();
for (const rel of globSync('*/examples/*.studyflow.yaml', { cwd: PLUGINS_DIR })) {
  const name = path.basename(rel).replace(/\.studyflow\.yaml$/, '');
  if (examplePaths.has(name)) throw new Error(`Two shipped examples are named "${name}".`);
  examplePaths.set(name, path.join(PLUGINS_DIR, rel));
}

/** Example names, sorted: the corpus every example-wide suite iterates. */
export const exampleNames: string[] = [...examplePaths.keys()].sort();

/** The runner SDK's folder, which the local runtime puts on a Python runner's `PYTHONPATH`: a spec that starts a
 * runner itself, or the CLI without the SDK beside it, gives the process this. */
export const RUNNER_SDK = path.join(process.cwd(), 'packages/runtime-local/python');

/** The example's file; `setInputFiles` opens it as the app would. */
export function examplePath(name: string): string {
  const file = examplePaths.get(name);
  if (!file) throw new Error(`No shipped example named "${name}".`);
  return file;
}

export function exampleFile(name: string): Buffer {
  return readFileSync(examplePath(name));
}

/** The example's `.studyflow.yaml` text. */
export function exampleText(name: string): string {
  return readFileSync(examplePath(name), 'utf8');
}

/** The example as BPMN XML: what its YAML spells. */
export async function exampleXml(name: string): Promise<string> {
  // Imported on first use: most e2e workers never read an example's XML, and the schemas install the catalog.
  const { studyModel } = await import('./schemas');
  return studyToXml(studyModel(exampleText(name)));
}

export function withoutDiagramInterchange(xml: string): string {
  return xml.replace(/\s*<bpmndi:BPMNDiagram[\s\S]*?<\/bpmndi:BPMNDiagram>/g, '');
}

/**
 * Hides the File System Access pickers, the way Firefox, Safari, and every mobile browser do.
 * Playwright cannot drive a native picker, so any test that wants a download needs this.
 */
async function withoutFileSystemAccess(page: Page): Promise<void> {
  await page.addInitScript(() => {
    for (const key of ['showOpenFilePicker', 'showSaveFilePicker']) {
      // The methods live on `Window.prototype`, so shadowing is what removes them.
      Object.defineProperty(window, key, { configurable: true, value: undefined });
    }
  });
}

/** The inspector open, as a person who opened it keeps it: set before the app loads, unless Settings are stored. */
async function withInspector(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify({ showInspector: true }));
  }, STORAGE_KEYS.settings);
}

/**
 * `pickers: true` keeps the File System Access pickers, for tests that stub them themselves. `inspector: false` opens
 * the app as it first opens, with the inspector closed and the inline inspector on the canvas.
 */
export async function gotoModeler(page: Page, { pickers = false, inspector = true, url = '/app' } = {}): Promise<void> {
  if (!pickers) await withoutFileSystemAccess(page);
  if (inspector) await withInspector(page);
  await page.goto(url);
  await expect(page.getByTestId('modeler-app')).toBeAttached();
  await expect(page.getByTestId('modeler-ready')).toBeAttached({ timeout: 30_000 });
  await expect(page.getByTestId('modeler-canvas')).toBeVisible();
}

/** The nav bar's title: the file the study saves into, or Untitled. A click opens the file card. */
export function fileTitle(page: Page): Locator {
  return page.getByTestId('file-status');
}

/** The study's name: the inspector's name field, which shows the study while nothing is selected. */
export function studyName(page: Page): Locator {
  return page.locator('[name="bpmn:name"]');
}

export async function renameStudy(page: Page, name: string): Promise<void> {
  await studyName(page).fill(name);
  await studyName(page).press('Tab');
}

/** The in-place label editor: the `<textarea>` the canvas overlays on the label being edited (`canvas/interaction/labelEditing.ts`). */
export function labelEditor(page: Page): Locator {
  return page.locator('.sf-label-editor');
}

export async function pressOnCanvas(page: Page, key: string): Promise<void> {
  await page.getByTestId('modeler-canvas').locator('svg[tabindex]').press(key);
}

export async function openCommandPalette(page: Page): Promise<void> {
  await page.getByRole('button', { name: /command palette/i }).click();
  await expect(page.getByRole('dialog').getByRole('textbox', { name: /search/i })).toBeVisible();
}

/**
 * Run palette commands by label: a string is the exact label, a regex its key word (`/^Save As/`) matched on the row.
 * The palette lists only what is at hand until something is typed, so each label is typed first, as a person would.
 */
export async function runPaletteCommand(page: Page, ...labels: (string | RegExp)[]): Promise<void> {
  await openCommandPalette(page);
  const dialog = page.getByRole('dialog');
  for (const label of labels) {
    await dialog.getByRole('textbox', { name: /search/i }).fill(typeof label === 'string' ? label : label.source.replace(/[\^$\\]/g, ''));
    const row = typeof label === 'string' ? dialog.getByText(label, { exact: true }) : dialog.getByRole('button', { name: label });
    await row.click();
  }
}

/** Runs the study one of the ways the composer's Run offers, picked from its menu; Run repeats that way from then on. */
export async function runBy(page: Page, way: 'Simulate on the Canvas' | 'Run in the Browser'): Promise<void> {
  await page.getByTestId('run-ways').click();
  await page.getByRole('menuitem', { name: way }).click();
}

/** "Open File..." opens a dialog; the picker is behind its Browse button. */
export async function browseForDiagram(page: Page): Promise<void> {
  await runPaletteCommand(page, /^Open File/);
  await expect(page.getByTestId('open-dialog')).toBeVisible();
  await page.getByTestId('open-dropzone').click();
}

/** Save as `format`, as a download; `before` has the dialog with the format chosen, for what it asks of that format. */
export async function exportDiagram(page: Page, format: string, before?: () => Promise<void>): Promise<Download> {
  await runPaletteCommand(page, /^Save As/);
  await expect(page.getByTestId('save-dialog')).toBeVisible();
  await page.getByTestId('export-format').selectOption(format);
  await before?.();

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('save-submit').click();
  return downloadPromise;
}

/** Click a tile (by its exact label) inside the currently open palette flyout. */
async function clickPaletteTile(page: Page, label: string): Promise<void> {
  // A flyout can list a BPMN item and a same-named schema extra; BPMN renders first, take the first match.
  const tile = page
    .locator('button:visible')
    .filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) })
    .first();
  await expect(tile).toBeVisible();
  await tile.click();
}

export async function addPaletteElement(
  page: Page,
  group: string,
  label: string,
  position: { x: number; y: number },
): Promise<void> {
  await page.getByRole('button', { name: group, exact: true }).click();
  await clickPaletteTile(page, label);
  await page.getByTestId('modeler-canvas').click({ position });
}

/** Add a plugin's element through the tools' +: found by name in the Add panel, narrowed to its plugin, then placed with a click. */
export async function addPluginElement(
  page: Page,
  plugin: string,
  label: string,
  position: { x: number; y: number },
): Promise<void> {
  await page.getByRole('button', { name: 'Add...' }).click();
  const panel = page.getByTestId('popup-menu');
  await panel.getByTestId('popup-menu-search').fill(label);
  await panel.getByRole('group', { name: 'Show' }).getByRole('button', { name: plugin, exact: true }).click();
  await panel.locator('[data-testid^="popup-menu-entry-"]').filter({ has: page.getByText(label, { exact: true }) }).first().click();
  await page.getByTestId('modeler-canvas').click({ position });
}

/** A section of the inspector, by the category it shows as the schemas name it: its title, which folds it. */
export function inspectorSection(page: Page, category: string): Locator {
  return page.getByTestId('inspector-root').locator(`[data-testid="inspector-section"][data-section="${category}"]`);
}

/** Unfolds a section of the inspector, which stays as it was left: a press on one already open would fold it. */
export async function openInspectorSection(page: Page, category: string): Promise<void> {
  const title = inspectorSection(page, category);
  if ((await title.getAttribute('aria-expanded')) !== 'true') await title.click();
  await expect(title).toHaveAttribute('aria-expanded', 'true');
}

export async function setSelectedElementName(page: Page, value: string): Promise<void> {
  const nameInput = page.locator('[name="bpmn:name"]');
  await expect(nameInput).toBeVisible();
  await nameInput.fill(value);
}

export async function readDownloadText(download: Download): Promise<string> {
  return (await readDownload(download)).toString('utf8');
}

export async function readDownload(download: Download): Promise<Buffer> {
  const filePath = await download.path();
  if (!filePath) {
    throw new Error('Downloaded file path is unavailable.');
  }

  return readFileSync(filePath);
}

/** Stage a studyflow XML as a hand-off (mimicking the modeler's "Run in the Browser"), then open the runtime. */
export async function runStudyflow(page: Page, id: string, xml: string): Promise<void> {
  const key = diagramHandoffKey(id);
  const envelope: DiagramHandoffEnvelope = { createdAt: Date.now(), xml };
  await page.addInitScript(
    ({ k, v }) => {
      try {
        localStorage.setItem(k, v);
      } catch {
        /* ignore */
      }
    },
    { k: key, v: JSON.stringify(envelope) },
  );
  await page.goto(`/run/?diagram=${id}&seed=42`);
}

/** A clipboard holding only a PNG, made in the page as a screenshot would be, fired as a paste at the canvas. */
export async function pastePng(page: Page, width: number, height: number): Promise<void> {
  await page.getByTestId('modeler-canvas').locator('svg[tabindex]').evaluate(async (svg, size) => {
    const canvas = Object.assign(document.createElement('canvas'), size);
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#c0392b';
    context.fillRect(0, 0, size.width, size.height);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!), 'image/png'));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([blob], 'image.png', { type: 'image/png' }));
    svg.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, { width, height });
}

/**
 * WCAG's contrast ratio of a text's ink against the ground under it: the backgrounds of the page down to the text,
 * each laid over the last on a white page, as a one-pixel canvas paints them (which reads any CSS colour).
 */
export async function textContrast(text: Locator): Promise<number> {
  return text.evaluate((el) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
    const pen = canvas.getContext('2d', { willReadFrequently: true })!;
    const paint = (color: string): number[] => {
      pen.fillStyle = color;
      pen.fillRect(0, 0, 1, 1);
      return [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    };
    const luminance = (rgb: number[]): number => {
      const [r, g, b] = rgb.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const layers: Element[] = [];
    for (let at: Element | null = el; at; at = at.parentElement) layers.unshift(at);
    let ground = paint('#ffffff');
    for (const layer of layers) ground = paint(getComputedStyle(layer).backgroundColor);
    const ink = paint(getComputedStyle(el).color);
    const [light, dark] = [luminance(ground), luminance(ink)].sort((a, b) => b - a);
    return (light + 0.05) / (dark + 0.05);
  });
}
