import type { Locator, Page } from '@playwright/test';
import { expect, test } from './e2e';

import { examplePath, exampleXml, gotoModeler } from './utils';
import { runAppCommand } from './appCommands';

/**
 * Token placement in the simulator and the provenance replay across containers:
 * expanded sub-processes are walked through their own start events, and a drill-down
 * mid-animation hides tokens off its plane instead of restarting them. `sklearn_pipeline`
 * ships an expanded (`prepare_data`) and a collapsed (`select_model`) sub-process. How a token
 * ends: it pops at an end event, and stays where its walk stopped short of one.
 */

async function openExample(page: Page, name: string, xml?: string): Promise<void> {
  await gotoModeler(page);
  await page.getByTestId('open-file-input').setInputFiles(xml
    ? { name: `${name}.bpmn`, mimeType: 'application/xml', buffer: Buffer.from(xml) }
    : examplePath(name));
  await expect(page.getByTestId('modeler-ready')).toBeAttached();
}

const box = (locator: Locator) => locator.evaluate((el) => {
  const r = (el as Element).getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height, display: getComputedStyle(el as Element).display };
});

const tokens = (page: Page, selector: string) => page.locator(selector).evaluateAll((els) => els.map((el) => {
  const r = el.getBoundingClientRect();
  return { cx: r.x + r.width / 2, cy: r.y + r.height / 2, shown: getComputedStyle(el).display !== 'none' };
}));

const inside = (p: { cx: number; cy: number }, b: { x: number; y: number; w: number; h: number }, pad = 2) =>
  p.cx >= b.x - pad && p.cx <= b.x + b.w + pad && p.cy >= b.y - pad && p.cy <= b.y + b.h + pad;

/** Each token's centre, the animation it plays (a pop at an end) and its opacity (0 as it fades). */
const tokenStyles = (page: Page) => page.locator('.studyflow-simulation-token').evaluateAll((els) => els.map((el) => {
  const r = el.getBoundingClientRect();
  const { animationName, opacity } = (el as SVGElement).style;
  return { cx: r.x + r.width / 2, cy: r.y + r.height / 2, animation: animationName, opacity };
}));

/** Two pools: one walks to its end event, the other stops short of one, at a task no flow leaves. */
const ENDS_AND_STOPS = `id: Defs_Ends
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
C:
  type: Collaboration
  participants:
    Ends: { name: Ends, processRef: P_Ends, bounds: 100 50 600 150 }
    Stops: { name: Stops, processRef: P_Stops, bounds: 100 250 600 150 }
P_Ends:
  type: Process
  flowElements:
    Begin: { type: StartEvent, bounds: 170 107 36 36 }
    Work: { type: Task, bounds: 260 85 100 80 }
    Done: { type: EndEvent, bounds: 420 107 36 36 }
    F_1: Begin -> Work
    F_2: Work -> Done
P_Stops:
  type: Process
  flowElements:
    Again: { type: StartEvent, bounds: 170 307 36 36 }
    Stuck: { type: Task, bounds: 260 285 100 80 }
    F_3: Again -> Stuck
`;

/** A pool of two instances, and a pool that starts on the message the first sends once both have ended. */
const COHORT_THEN_ONCE = `id: Defs_Cohort
schemas:
  studyflow: http://behaverse.org/schemas/studyflow/v1
C:
  type: Collaboration
  participants:
    Each:
      name: Each
      multiplicity:
        maximum: 2
      process: $P_Each
    Once:
      name: Once
      process: $P_Once
  messageFlows:
    M_All:
      source: $Each
      target: $All
      message: $Ended
Ended:
  type: Message
P_Each:
  type: Process
  elements:
    Arrive:
      type: StartEvent
    Leave:
      type: EndEvent
    F_1:
      source: $Arrive
      target: $Leave
P_Once:
  type: Process
  elements:
    All:
      type: StartEvent
      eventDefinitions:
        - type: MessageEventDefinition
          message: $Ended
    Finish:
      type: EndEvent
    F_2:
      source: $All
      target: $Finish
layout:
  Each: {bounds: 100 50 600 150}
  Once: {bounds: 100 250 600 150}
  M_All: {waypoint: "300,200 300,307"}
  Arrive: {bounds: 170 107 36 36}
  Leave: {bounds: 420 107 36 36}
  All: {bounds: 282 307 36 36}
  Finish: {bounds: 520 307 36 36}
  F_1: 206,125 420,125
  F_2: 318,325 520,325
`;

const shape = (page: Page, id: string) => page.locator(`g[data-element-id="${id}"]`);
const drilldown = (page: Page, id: string) => shape(page, id).click({ position: { x: 12, y: 12 } })
  .then(() => page.getByTestId('context-pad-drilldown').click());

test.describe('token simulation', () => {
  test('tokens walk into an expanded sub-process, survive leaving a drilled-down plane, and pop at an end or stand where they stop', async ({ page }) => {
    await openExample(page, 'sklearn_pipeline');
    const app = page.getByTestId('modeler-app');
    await page.getByRole('button', { name: /^simulate$/i }).click();
    await expect(app).toHaveClass(/simulation-active/);

    // Some token reaches the inner tasks of `prepare_data`, the expanded sub-process.
    const inner = await Promise.all(['select_features', 'select_target', 'split_train_test'].map((id) => box(shape(page, id))));
    await expect.poll(async () => (await tokens(page, '.studyflow-simulation-token'))
      .some((t) => t.shown && inner.some((b) => inside(t, b))), { timeout: 15_000 }).toBe(true);

    // The transport holds them: paused, no token moves and no run starts; a step moves them on to where one arrives
    // next, and holds again.
    await page.getByRole('button', { name: 'Pause simulation' }).click();
    const centres = async () => (await tokens(page, '.studyflow-simulation-token')).map((t) => `${Math.round(t.cx)},${Math.round(t.cy)}`).join(' ');
    await page.waitForTimeout(500); // a token already popping at an end is gone by now
    const held = await centres();
    await page.waitForTimeout(500);
    expect(await centres(), 'paused, nothing moves').toBe(held);
    await page.getByRole('button', { name: 'Step simulation' }).click();
    await expect.poll(centres).not.toBe(held);
    await page.getByRole('button', { name: 'Resume simulation' }).click();
    await page.getByTitle(/stop/i).click();
    await expect(app, 'Stop restores editing').not.toHaveClass(/simulation-active/);

    // Simulating inside the expanded container: tokens spawn at its own start and stay in its frame.
    await drilldown(page, 'prepare_data');
    await expect(shape(page, 'start_analysis')).toBeHidden();
    await page.getByRole('button', { name: /^simulate$/i }).click();
    // The container's own frame is not drawn on its plane, so its contents give the bounds.
    const contents = await Promise.all(['prepare_start', ...['select_features', 'select_target', 'split_train_test'], 'prepare_end'].map((id) => box(shape(page, id))));
    const frame = {
      x: Math.min(...contents.map((b) => b.x)),
      y: Math.min(...contents.map((b) => b.y)),
      w: Math.max(...contents.map((b) => b.x + b.w)) - Math.min(...contents.map((b) => b.x)),
      h: Math.max(...contents.map((b) => b.y + b.h)) - Math.min(...contents.map((b) => b.y)),
    };
    await expect.poll(async () => {
      // Tokens that leave through `prepare_end` walk the hidden root plane, so only the shown ones count.
      const all = await tokens(page, '.studyflow-simulation-token');
      return all.some((t) => t.shown) && all.filter((t) => t.shown).every((t) => inside(t, frame, 12));
    }, { timeout: 10_000 }).toBe(true);

    // Leaving the plane mid-animation keeps them walking: nothing restarts, and they carry on
    // out of the container onto the root plane.
    await page.getByTestId('breadcrumb-sklearn_pipeline').click();
    const root = await box(shape(page, 'prepare_data'));
    await expect.poll(async () => (await tokens(page, '.studyflow-simulation-token')).every((t) => t.shown)).toBe(true);
    await expect.poll(async () => (await tokens(page, '.studyflow-simulation-token'))
      .some((t) => t.shown && !inside(t, root, 12)), { timeout: 15_000 }).toBe(true);
    await page.getByTitle(/stop/i).click();

    // A collapsed sub-process spawns tokens at its own start event; leaving its plane hides
    // the ones still inside instead of dropping them.
    await drilldown(page, 'select_model');
    await expect(shape(page, 'build_pipeline')).toBeVisible();
    await page.getByRole('button', { name: /^simulate$/i }).click();
    const plane = await box(shape(page, 'build_pipeline'));
    await expect.poll(async () => (await tokens(page, '.studyflow-simulation-token'))
      .some((t) => t.shown && Math.abs(t.cy - (plane.y + plane.h / 2)) < plane.h), { timeout: 10_000 }).toBe(true);
    await page.getByTestId('breadcrumb-sklearn_pipeline').click();
    await expect.poll(async () => (await tokens(page, '.studyflow-simulation-token')).some((t) => !t.shown)).toBe(true);
    await expect.poll(async () => (await tokens(page, '.studyflow-simulation-token')).some((t) => t.shown)).toBe(true);

    // Another study opened mid-simulation starts over. A token that reaches its end event pops there; one whose walk
    // stops short stays where it stopped, side by side with the ones that stopped there before. A run starts only while
    // fewer than five tokens walk, two to a run here, so with four in `Stuck` at once, one at least has stayed. Five
    // stand side by side; the sixth takes the place of the oldest, which fades.
    await page.getByTestId('open-file-input').setInputFiles({ name: 'ends.studyflow.yaml', mimeType: 'text/yaml', buffer: Buffer.from(ENDS_AND_STOPS) });
    await expect(shape(page, 'Stuck')).toBeVisible();
    await expect(app).toHaveClass(/simulation-active/);
    const [done, stuck] = await Promise.all([box(shape(page, 'Done')), box(shape(page, 'Stuck'))]);
    await expect.poll(async () => (await tokenStyles(page)).some((t) => t.animation === 'token-pop' && inside(t, done)),
      { intervals: [50], timeout: 10_000 }).toBe(true);
    await expect.poll(async () => (await tokens(page, '.studyflow-simulation-token')).filter((t) => inside(t, stuck)).length,
      { timeout: 10_000 }).toBeGreaterThan(3);
    await expect.poll(async () => (await tokenStyles(page)).some((t) => t.opacity === '0'),
      { intervals: [50], timeout: 15_000 }).toBe(true);
    expect((await tokens(page, '.studyflow-simulation-token'))
      .filter((t) => t.cy >= stuck.y && t.cy <= stuck.y + stuck.h && t.cx > stuck.x + stuck.w + 2), 'none stands past the task').toHaveLength(0);

    // A pool of several instances walks each on a token of its own and sends its message once the last has ended, so
    // the pool that message starts runs to its end.
    await page.getByTestId('open-file-input').setInputFiles({ name: 'cohort.studyflow.yaml', mimeType: 'text/yaml', buffer: Buffer.from(COHORT_THEN_ONCE) });
    await expect(shape(page, 'Finish')).toBeVisible();
    const finish = await box(shape(page, 'Finish'));
    await expect.poll(async () => (await tokenStyles(page)).some((t) => t.animation === 'token-pop' && inside(t, finish)),
      { intervals: [50], timeout: 15_000 }).toBe(true);
  });
});

/** Stamp an `executed` record on `id`, into the extension elements the example already gives it. */
function stamped(xml: string, id: string, when: string): string {
  const ext = new RegExp(`(<bpmn:\\w+ id="${id}"[^>]*>[\\s\\S]*?<bpmn:extensionElements>)`);
  expect(xml).toMatch(ext);
  return xml.replace(ext, `$1<prov:activity action="executed" when="${when}" />`);
}

test('the replay enters and leaves the plane of the element a record names, and its minimap rings that element on the main diagram', async ({ page }) => {
  let xml = await exampleXml('sklearn_pipeline');
  xml = stamped(xml, 'start_analysis', '2026-09-01T10:00:00Z');
  xml = stamped(xml, 'cross_validate', '2026-09-01T10:00:05Z');
  await openExample(page, 'sklearn_pipeline', xml);
  const minimap = page.getByTestId('minimap');
  await expect(minimap, 'only a replay shows it').toHaveCount(0);
  // A replay starts from the run trail's own view.
  await runAppCommand(page, 'view-provenance');
  await page.getByRole('button', { name: 'Replay on the canvas' }).click();
  const replay = page.getByTestId('provenance-replay');
  await replay.getByRole('button', { name: /end/i }).click();
  // It keeps to the main diagram: a step inside a collapsed sub-process rings the sub-process.
  await expect(minimap).toHaveAttribute('data-focus', 'select_model');
  // It stands over the bar's right end, once the bar has eased to the replay's width.
  await expect(async () => {
    const [map, bar] = [(await minimap.boundingBox())!, (await replay.boundingBox())!];
    expect(map.y + map.height).toBeLessThanOrEqual(bar.y);
    expect(map.x + map.width).toBeCloseTo(bar.x + bar.width, 0);
  }).toPass();

  // `cross_validate` lives in the collapsed `select_model`: the replay drills in and lands on it.
  await expect(shape(page, 'cross_validate')).toBeVisible({ timeout: 10_000 });
  await expect(shape(page, 'prepare_data')).toBeHidden();
  await expect.poll(async () => {
    const [token] = await tokens(page, '.studyflow-replay-token');
    return token?.shown && inside(token, await box(shape(page, 'cross_validate')));
  }, { timeout: 10_000 }).toBe(true);

  // Stepping back to the root-plane record surfaces again.
  await replay.getByRole('button', { name: /back/i }).click();
  await expect(minimap).toHaveAttribute('data-focus', 'start_analysis');
  await expect(shape(page, 'start_analysis')).toBeVisible({ timeout: 10_000 });
  await expect(shape(page, 'cross_validate')).toBeHidden();
  await expect.poll(async () => {
    const [token] = await tokens(page, '.studyflow-replay-token');
    return token?.shown && inside(token, await box(shape(page, 'start_analysis')));
  }, { timeout: 10_000 }).toBe(true);

  await replay.getByRole('button', { name: /close replay/i }).click();
  await expect(minimap).toHaveCount(0);
});
