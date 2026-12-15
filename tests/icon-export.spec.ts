import type { Page } from '@playwright/test';
import { expect, test } from './e2e';

import { examplePath, exportDiagram, gotoModeler, readDownload, readDownloadText, studyName } from './utils';

// The canvas draws each glyph as paths read from the app's stylesheet, so an export needs no network and no icon pass.

async function openExample(page: Page, name: string, title: string): Promise<void> {
  await page.getByTestId('open-file-input').setInputFiles(examplePath(name));
  await expect(studyName(page)).toHaveValue(title);
}

/** A red `data:` image icon: the raster paints it in the ink, never its own red. */
const IMAGE_ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="#f00"/></svg>')}`;
const IMAGE_ICON_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    xmlns:studyflow="https://w3id.org/studyflow/core" id="Defs" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process" isExecutable="false">
    <bpmn:userTask id="Task" name="Ask" studyflow:icon="${IMAGE_ICON}" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram">
    <bpmndi:BPMNPlane id="Plane" bpmnElement="Process">
      <bpmndi:BPMNShape id="Task_di" bpmnElement="Task"><dc:Bounds x="100" y="100" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

test.describe('native SVG icons', () => {
  test('the canvas and its SVG and PNG exports carry glyph paths, fetched from nowhere, and a data: image icon is painted', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => { if (request.url().includes('iconify')) requests.push(request.url()); });
    await gotoModeler(page);
    // kitchensink holds typed tasks, markers, and container activities, which BPMN draws no type glyph for.
    await openExample(page, 'kitchensink', 'Studyflow element catalog (kitchen sink)');

    const canvas = page.getByTestId('modeler-canvas');
    await expect(canvas.locator('svg.sf-icon path').first()).toBeAttached();
    await expect(canvas.locator('foreignObject.icon-container')).toHaveCount(0);

    const svg = await readDownloadText(await exportDiagram(page, 'svg'));
    expect(svg).toMatch(/<svg[^>]*class="sf-icon"[^>]*>\s*<path/);
    // The export paints without a stylesheet: `currentColor` is already the element's stroke.
    expect(svg).not.toContain('foreignObject');
    expect(svg).not.toContain('data-icon-class');
    expect(svg).not.toContain('currentColor');

    const png = await readDownload(await exportDiagram(page, 'png'));
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

    await page.getByTestId('open-file-input').setInputFiles({
      name: 'image_icon.studyflow', mimeType: 'application/xml', buffer: Buffer.from(IMAGE_ICON_XML),
    });
    await expect(canvas.locator('g.sf-icon[data-icon-key="UserTask"] > image')).toBeAttached();

    // An `<image>` leaves the raster readable, where a foreignObject taints it; only the glyph is in the muted ink (#57534e).
    const imagePng = await readDownload(await exportDiagram(page, 'png'));
    const painted = await page.evaluate(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const context = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      const near = (i: number, [r, g, b]: number[]) => Math.abs(data[i] - r) <= 2 && Math.abs(data[i + 1] - g) <= 2 && Math.abs(data[i + 2] - b) <= 2;
      let ink = 0;
      let red = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (near(i, [0x57, 0x53, 0x4e])) ink += 1;
        if (data[i] > 200 && data[i + 1] < 50 && data[i + 2] < 50) red += 1;
      }
      return { ink, red };
    }, imagePng.toString('base64'));
    expect(painted.ink).toBeGreaterThan(20);
    expect(painted.red).toBe(0);
    expect(requests).toEqual([]);
  });
});
