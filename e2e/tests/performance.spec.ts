import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { BENCH_STORAGE_KEY, bigBench } from './support/bigBench';
import { bigCircuit } from './support/bigCircuit';

/**
 * NFR-4: the editor holds 60 fps while panning and zooming a circuit of 500 components and 800 wires, and a property
 * edit re-renders only the part that changed. This measures how long each animation frame takes while the pointer
 * pans the drawing and the wheel zooms it, and how long an edit takes to reach the screen.
 *
 * A CI runner is slower than "a mid-range laptop" (it draws in software), so the limits here are looser than the
 * requirement. The numbers are printed so a person can compare them with the target and with earlier runs.
 */
const STORAGE_KEY = 'eee.designer.document.v1';

interface FrameStats {
  frames: number;
  medianMs: number;
  p95Ms: number;
  worstMs: number;
  over34: number;
}

async function startFrameLog(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __stop: boolean };
    w.__frames = [];
    w.__stop = false;
    let last = performance.now();
    const loop = (now: number): void => {
      w.__frames.push(now - last);
      last = now;
      if (!w.__stop) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}

async function stopFrameLog(page: Page): Promise<FrameStats> {
  const frames = await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __stop: boolean };
    w.__stop = true;
    return w.__frames.slice(1);
  });
  const sorted = [...frames].sort((a, b) => a - b);
  const at = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  return {
    frames: frames.length,
    medianMs: at(0.5),
    p95Ms: at(0.95),
    worstMs: sorted[sorted.length - 1] ?? 0,
    over34: frames.filter((f) => f > 34).length,
  };
}

const show = (label: string, stats: FrameStats): string =>
  `${label}: ${stats.frames} frames, median ${stats.medianMs.toFixed(1)} ms, p95 ${stats.p95Ms.toFixed(1)} ms, worst ${stats.worstMs.toFixed(1)} ms, ${stats.over34} over 34 ms`;

test.describe('editor performance with 500 components and 800 wires (NFR-4)', () => {
  test.beforeEach(async ({ page }) => {
    const big = bigCircuit();
    expect(big).toMatchObject({ components: 500, wires: 800 });
    await page.addInitScript(({ key, text }) => window.localStorage.setItem(key, text), {
      key: STORAGE_KEY,
      text: JSON.stringify(big.document),
    });
    await page.goto('/designer');
    await expect(page.getByText('500 parts, 800 wires')).toBeVisible({ timeout: 20_000 });
  });

  test('panning and zooming stay smooth', async ({ page }) => {
    const canvas = page.getByRole('application', { name: /Circuit drawing canvas/ });
    const box = (await canvas.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    await page.getByRole('button', { name: 'Pan (hold Space)' }).click();
    await startFrameLog(page);
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 90; i += 1) await page.mouse.move(cx + i * 4, cy + i * 2);
    for (let i = 90; i >= 0; i -= 1) await page.mouse.move(cx + i * 4, cy + i * 2);
    await page.mouse.up();
    const pan = await stopFrameLog(page);

    await startFrameLog(page);
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 25; i += 1) await page.mouse.wheel(0, -120);
    for (let i = 0; i < 25; i += 1) await page.mouse.wheel(0, 120);
    const zoom = await stopFrameLog(page);

    console.log(show('pan ', pan));
    console.log(show('zoom', zoom));
    test
      .info()
      .annotations.push(
        { type: 'pan', description: show('pan', pan) },
        { type: 'zoom', description: show('zoom', zoom) },
      );
    for (const stats of [pan, zoom]) {
      expect(stats.frames).toBeGreaterThan(20);
      // At least 30 frames a second in the middle, and no pause long enough to be felt, on a slow runner.
      expect(stats.medianMs).toBeLessThan(34);
      expect(stats.p95Ms).toBeLessThan(100);
    }
  });

  test('a property edit reaches the screen quickly', async ({ page }) => {
    await page.getByRole('tab', { name: 'Parts' }).click();
    await page.getByRole('button', { name: 'R7', exact: true }).click();
    const resistance = page.getByLabel(/^Resistance/);
    await expect(resistance).toBeVisible();

    // A CPU profile of the edits, kept as an artifact so that a slow edit can be traced to the code that is slow.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
    await cdp.send('Profiler.start');

    // The edit is timed inside the page. Driving it with locator calls would measure Playwright's own work
    // (it scans the page for labels on every call), not the editor's.
    const field = await resistance.elementHandle();
    const timings = await field!.evaluate(async (input: HTMLInputElement) => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      const twoFrames = (): Promise<void> =>
        new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      const results: number[] = [];
      for (const value of ['2k', '3k', '4.7k', '10k', '22k']) {
        input.focus();
        setValue.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const started = performance.now();
        input.blur(); // the editor commits on blur
        await twoFrames();
        results.push(Math.round(performance.now() - started));
      }
      return results;
    });
    const { profile } = await cdp.send('Profiler.stop');
    mkdirSync('profiles', { recursive: true });
    writeFileSync('profiles/edit.cpuprofile', JSON.stringify(profile));
    // The edits took effect: the saved drawing holds the last value, so the timings are not of a rejected edit.
    await expect
      .poll(
        () =>
          page.evaluate((key) => {
            const doc = JSON.parse(window.localStorage.getItem(key) ?? '{}') as {
              components?: Record<string, { ref?: string; params?: Record<string, unknown> }>;
            };
            const part = Object.values(doc.components ?? {}).find((c) => c.ref === 'R7');
            return part?.params?.['resistance'];
          }, STORAGE_KEY),
        { timeout: 10_000 },
      )
      .toBe(22000);
    const sorted = [...timings].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)]!;
    console.log(`edit: ${timings.join(' ms, ')} ms (median ${median} ms)`);
    test.info().annotations.push({
      type: 'edit',
      description: `median ${median} ms of ${timings.join(', ')}`,
    });
    expect(median).toBeLessThan(150);
  });
});

/**
 * The Virtual Lab bench with a full-size breadboard, the four instruments and 40 parts: panning and zooming stay at
 * the same frame rate the Designer holds (docs/virtual-lab/01, VNFR-2).
 */
test.describe('Virtual Lab bench with 40 parts, 4 instruments and a full breadboard', () => {
  test('panning and zooming stay smooth', async ({ page }) => {
    const big = bigBench(40);
    expect(big.parts).toBe(40);
    await page.addInitScript(({ key, text }) => window.localStorage.setItem(key, text), {
      key: BENCH_STORAGE_KEY,
      text: JSON.stringify(big.document),
    });
    await page.goto('/virtual-lab');
    const canvas = page.getByRole('application', { name: /Laboratory bench/ });
    await expect(canvas).toBeVisible();
    await page.getByRole('tab', { name: 'Objects' }).click();
    await expect(
      page.getByRole('table', { name: 'Objects on the bench' }).getByRole('button', { name: 'U8' }),
    ).toBeVisible();
    const box = (await canvas.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    await page.getByRole('button', { name: 'Pan (H)' }).click();
    await startFrameLog(page);
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 90; i += 1) await page.mouse.move(cx + i * 4, cy + i * 2);
    for (let i = 90; i >= 0; i -= 1) await page.mouse.move(cx + i * 4, cy + i * 2);
    await page.mouse.up();
    const pan = await stopFrameLog(page);

    await startFrameLog(page);
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 25; i += 1) await page.mouse.wheel(0, -120);
    for (let i = 0; i < 25; i += 1) await page.mouse.wheel(0, 120);
    const zoom = await stopFrameLog(page);

    console.log(show('bench pan ', pan));
    console.log(show('bench zoom', zoom));
    test
      .info()
      .annotations.push(
        { type: 'bench-pan', description: show('pan', pan) },
        { type: 'bench-zoom', description: show('zoom', zoom) },
      );
    for (const stats of [pan, zoom]) {
      expect(stats.frames).toBeGreaterThan(20);
      expect(stats.medianMs).toBeLessThan(34);
      expect(stats.p95Ms).toBeLessThan(100);
    }
  });
});
