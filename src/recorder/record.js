import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { discoverPages } from './discover.js';
import { convertToMp4 } from '../utils/ffmpeg.js';
import { validateUrl } from '../utils/validateUrl.js';

const SETTINGS = {
  width: 1440,
  height: 900,
  fps: 24,
  maxPages: 12,
  maxScrollSteps: 18,
  scrollPauseMs: 550,
  settleMs: 1200,
  navigationTimeoutMs: 20000,
  maxDurationMs: 10 * 60 * 1000,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function hoverVisibleTargets(page) {
  const candidates = page.locator('header a, nav a, [role="menuitem"], button, [role="button"], summary');
  const count = await candidates.count().catch(() => 0);
  let hovered = 0;
  for (let index = 0; index < Math.min(count, 12) && hovered < 3; index++) {
    const item = candidates.nth(index);
    try {
      if (!(await item.isVisible({ timeout: 250 }))) continue;
      const box = await item.boundingBox();
      if (!box || box.width < 3 || box.height < 3) continue;
      await item.hover({ timeout: 800 });
      await sleep(350);
      hovered++;
    } catch {
      // Interactive elements can disappear during normal page rendering.
    }
  }
}

async function explorePage(page) {
  await sleep(SETTINGS.settleMs);
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  await page.mouse.move(Math.round(SETTINGS.width * 0.72), Math.round(SETTINGS.height * 0.35), { steps: 6 }).catch(() => {});
  await hoverVisibleTargets(page);

  let previousY = -1;
  for (let step = 0; step < SETTINGS.maxScrollSteps; step++) {
    const metrics = await page.evaluate(() => ({
      y: window.scrollY,
      height: document.documentElement.scrollHeight,
      viewport: window.innerHeight,
    })).catch(() => null);
    if (!metrics || (metrics.y === previousY && metrics.y + metrics.viewport >= metrics.height - 4)) break;
    previousY = metrics.y;
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'smooth' }),
      Math.min(metrics.y + Math.round(metrics.viewport * 0.75), metrics.height)).catch(() => {});
    await sleep(SETTINGS.scrollPauseMs);
    await page.mouse.move(
      Math.round(SETTINGS.width * (0.25 + (step % 4) * 0.12)),
      Math.round(SETTINGS.height * 0.48),
      { steps: 5 },
    ).catch(() => {});
    if (step % 3 === 0) await hoverVisibleTargets(page);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })).catch(() => {});
  await sleep(500);
}

export async function recordWebsite(startUrl, outputPath, onProgress = () => {}, {
  validateDestination = validateUrl,
} = {}) {
  const startedAt = Date.now();
  const emit = (progress) => onProgress(progress);
  const browser = await chromium.launch({ headless: true, args: ['--disable-dev-shm-usage'] });
  let context;

  try {
    emit({ stage: 'discovering', message: 'Finding pages on this website…' });
    const pages = await discoverPages(browser, startUrl, {
      maxPages: SETTINGS.maxPages,
      navigationTimeoutMs: SETTINGS.navigationTimeoutMs,
      validateDestination,
      onProgress: emit,
    });

    const tempDir = path.dirname(outputPath);
    context = await browser.newContext({
      viewport: { width: SETTINGS.width, height: SETTINGS.height },
      screen: { width: SETTINGS.width, height: SETTINGS.height },
      deviceScaleFactor: 1,
      reducedMotion: 'no-preference',
      recordVideo: { dir: tempDir, size: { width: SETTINGS.width, height: SETTINGS.height } },
    });
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(SETTINGS.navigationTimeoutMs);
    await context.route('**/*', async (route) => {
      const request = route.request();
      const requestUrl = request.url();
      if (/^(?:data|blob|about):/i.test(requestUrl)) {
        await route.continue();
        return;
      }
      try {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame() &&
            new URL(requestUrl).origin !== startUrl.origin) {
          await route.abort('blockedbyclient');
          return;
        }
        await validateDestination(requestUrl);
        await route.continue();
      } catch {
        await route.abort('blockedbyclient');
      }
    });
    page.on('dialog', (dialog) => dialog.dismiss().catch(() => {}));

    emit({ stage: 'recording', message: `Recording page 1 of ${pages.length}`, current: 0, total: pages.length });
    for (let index = 0; index < pages.length; index++) {
      if (Date.now() - startedAt >= SETTINGS.maxDurationMs) break;
      emit({
        stage: 'recording',
        message: `Recording page ${index + 1} of ${pages.length}`,
        current: index,
        total: pages.length,
      });
      try {
        await validateDestination(pages[index]);
        await page.goto(pages[index], {
          waitUntil: 'domcontentloaded',
          timeout: SETTINGS.navigationTimeoutMs,
        });
        await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
        await explorePage(page);
      } catch {
        // Keep the continuous capture and move on if one page cannot load or settle.
        await sleep(700);
      }
    }

    emit({ stage: 'processing', message: 'Preparing your MP4…' });
    const video = page.video();
    await context.close();
    context = undefined;
    if (!video) throw new Error('The browser did not produce a video recording.');
    const webmPath = await video.path();
    await convertToMp4(webmPath, outputPath, SETTINGS);
    await fs.rm(webmPath, { force: true });
    emit({ stage: 'complete', message: 'Recording is ready to download!', downloadUrl: `/api/recordings/${path.basename(outputPath)}` });
  } finally {
    if (context) await context.close().catch(() => {});
    await browser.close();
  }
}
