import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, type Download, type Locator, type Page } from '@playwright/test';

import { studyToXml } from '@core/document';
import { diagramHandoffKey, STORAGE_KEYS, type DiagramHandoffEnvelope } from '@core/storage';

const PLUGINS_DIR = path.join(process.cwd(), 'plugins');

/** An example's name is its file less `.studyflow.yaml`, and its gallery card's test id. */
const examplePaths = new Map<string, string>();
for (const rel of globSync('*/examples/*.studyflow.yaml', { cwd: PLUGINS_DIR })) {
  const name = path.basename(rel).replace(/\.studyflow\.yaml$/, '');
  if (examplePaths.has(name)) throw new Error(`Two shipped examples are named "${name}".`);
  examplePaths.set(name, path.join(PLUGINS_DIR, rel));
}

export const exampleNames: string[] = [...examplePaths.keys()].sort();

/** The `PYTHONPATH` the local runtime gives a Python runner, for a spec that starts one itself. */
export const RUNNER_SDK = path.join(process.cwd(), 'packages/runtime-local/python');

export function examplePath(name: string): string {
  const file = examplePaths.get(name);
  if (!file) throw new Error(`No shipped example named "${name}".`);
  return file;
}

export function exampleFile(name: string): Buffer {
  return readFileSync(examplePath(name));
}

export function exampleText(name: string): string {
  return readFileSync(examplePath(name), 'utf8');
}

export async function exampleXml(name: string): Promise<string> {
  // Imported lazily: most e2e workers never need the schemas' catalog.
  const { studyModel } = await import('./schemas');
  return studyToXml(studyModel(exampleText(name)));
}

export function withoutDiagramInterchange(xml: string): string {
  return xml.replace(/\s*<bpmndi:BPMNDiagram[\s\S]*?<\/bpmndi:BPMNDiagram>/g, '');
}

/** Hides the File System Access pickers, as Firefox and Safari lack them: Playwright cannot drive a native picker. */
async function withoutFileSystemAccess(page: Page): Promise<void> {
  await page.addInitScript(() => {
    for (const key of ['showOpenFilePicker', 'showSaveFilePicker']) {
      // The methods live on `Window.prototype`, so shadowing is what removes them.
      Object.defineProperty(window, key, { configurable: true, value: undefined });
    }
  });
}

/** Keeps the inspector open as a stored setting would, unless Settings are already stored. */
async function withInspector(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify({ showInspector: true }));
  }, STORAGE_KEYS.settings);
}

/** `pickers: true` keeps the pickers for a test that stubs them; `inspector: false` opens the app as a first visit does. */
export async function gotoModeler(page: Page, { pickers = false, inspector = true, url = '/app' } = {}): Promise<void> {
  if (!pickers) await withoutFileSystemAccess(page);
  if (inspector) await withInspector(page);
  await page.goto(url);
  await expect(page.getByTestId('modeler-app')).toBeAttached();
  await expect(page.getByTestId('modeler-ready')).toBeAttached({ timeout: 30_000 });
  await expect(page.getByTestId('modeler-canvas')).toBeVisible();
}

/** The nav bar's title: the linked file, or Untitled; a click opens the file card. */
export function fileTitle(page: Page): Locator {
  return page.getByTestId('file-status');
}

/** The inspector's name field, which shows the study's while nothing is selected. */
export function studyName(page: Page): Locator {
  return page.locator('[name="bpmn:name"]');
}

/** The question a study with changes in no file asks before another opens in its place. */
export function unsavedQuestion(page: Page): Locator {
  return page.getByTestId('unsaved-question');
}

export async function renameStudy(page: Page, name: string): Promise<void> {
  await studyName(page).fill(name);
  await studyName(page).press('Tab');
}

/** The `<textarea>` the canvas overlays on the label being edited. */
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

/** A string is the exact label, a regex matches the row. Each is typed: until then the palette lists only what is at hand. */
export async function runPaletteCommand(page: Page, ...labels: (string | RegExp)[]): Promise<void> {
  await openCommandPalette(page);
  const dialog = page.getByRole('dialog');
  for (const label of labels) {
    await dialog.getByRole('textbox', { name: /search/i }).fill(typeof label === 'string' ? label : label.source.replace(/[\^$\\]/g, ''));
    const row = typeof label === 'string' ? dialog.getByText(label, { exact: true }) : dialog.getByRole('button', { name: label });
    await row.click();
  }
}

/** Picks a way from the composer's Run menu; Run repeats that way from then on. */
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

/** `before` runs once the format is chosen, to answer what the dialog asks of it. */
export async function exportDiagram(page: Page, format: string, before?: () => Promise<void>): Promise<Download> {
  await runPaletteCommand(page, /^Save As/);
  await expect(page.getByTestId('save-dialog')).toBeVisible();
  await page.getByTestId('export-format').selectOption(format);
  await before?.();

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('save-submit').click();
  return downloadPromise;
}

async function clickPaletteTile(page: Page, label: string): Promise<void> {
  // A BPMN item and a same-named schema extra can both match; BPMN's renders first.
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

/** A section's title, which folds it; `category` as the schemas name it. */
export function inspectorSection(page: Page, category: string): Locator {
  return page.getByTestId('inspector-root').locator(`[data-testid="inspector-section"][data-section="${category}"]`);
}

/** A section stays as it was left, so a press on an open one would fold it. */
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

/** Stages `xml` as the modeler's Run in the Browser hands it off, then opens the runtime. */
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

/** Pastes a clipboard holding only a PNG at the canvas, as after a screenshot. */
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

/** WCAG contrast of the text on its ground: each ancestor's background laid over white, read through a one-pixel canvas. */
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
