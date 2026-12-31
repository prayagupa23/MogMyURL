import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { validateUrl } from './utils/validateUrl.js';
import { gradients, entrances } from '../public/finishes.js';

const viewports = [
  { width: 1440, height: 875, scale: 2 },
  { width: 390, height: 842, scale: 3 },
];

export async function withBrowser(signal, work, args = []) {
  signal.throwIfAborted();
  const launchArgs = args.includes('--disable-dev-shm-usage') ? args : ['--disable-dev-shm-usage', ...args];
  const browser = await chromium.launch({ headless:true, timeout:12000, args: launchArgs,
    ...(launchArgs.includes('--enable-gpu') ? {channel:'chromium'} : {}) });
  const close = () => browser.close().catch(() => {});
  signal.addEventListener('abort', close, { once:true });
  try {
    signal.throwIfAborted();
    return await work(browser);
  } finally {
    signal.removeEventListener('abort', close);
    await close();
  }
}

export async function openWebsite(browser, url, {width,height,scale}, validate, recording = false, origin) {
  const context = await browser.newContext({
    viewport:{width,height}, screen:{width,height}, deviceScaleFactor:scale,
    isMobile:width < 600, hasTouch:width < 600, acceptDownloads:false,
    serviceWorkers:'block', reducedMotion:recording ? 'no-preference' : 'reduce',
  });
  const page = await context.newPage();
  page.on('dialog', dialog => dialog.dismiss().catch(() => {}));
  context.on('page', other => { if (other !== page) other.close().catch(() => {}); });
  await context.routeWebSocket('**/*', socket => socket.close());
  let loaded = false;
  await context.route('**/*', async route => {
    const req = route.request();
    try {
      if (/^(data|blob|about):/.test(req.url())) return await route.continue();
      if (req.isNavigationRequest() && req.frame() === page.mainFrame() &&
          (loaded || (origin && new URL(req.url()).origin !== origin))) return await route.abort();
      if (req.resourceType() === 'eventsource' || (!recording && req.resourceType() === 'media')) return await route.abort();
      await validate(req.url());
      // Inspect redirects before handing them back to the browser.
      const response = await route.fetch({maxRedirects:0,timeout:15000});
      try {
        const location = response.headers().location;
        if (location && response.status() >= 300 && response.status() < 400) {
          const next = new URL(location,req.url());
          if (origin && req.isNavigationRequest() && next.origin !== origin) return await route.abort();
          await validate(next.href);
        }
        await route.fulfill({response});
      } finally {
        await response.dispose();
      }
    } catch {
      await route.abort('blockedbyclient').catch(() => {});
    }
  });
  let response;
  try {
    response = await page.goto(url, {waitUntil:'domcontentloaded',timeout:24000});
  } catch (error) {
    await context.close().catch(() => {});
    throw error;
  }
  if (!response?.ok()) {
    await context.close();
    throw new Error('Website did not load');
  }
  loaded = true;
  return page;
}

export async function settle(page) {
  await page.waitForLoadState('load', {timeout:5500}).catch(() => {});
  await page.evaluate(async () => {
    const visible = [...document.images].filter(img => img.getBoundingClientRect().top < innerHeight * 2).slice(0,40);
    await Promise.race([
      Promise.allSettled([document.fonts.ready, ...visible.map(img => img.decode())]),
      new Promise(resolve => setTimeout(resolve,2500)),
    ]);
  });
  await page.waitForTimeout(750);
}

async function captureScreen(browser, url, view, validate) {
  const page = await openWebsite(browser,url,view,validate);
  await settle(page);
  const image = await page.screenshot({type:'png',animations:'disabled',timeout:8000});
  return 'data:image/png;base64,' + image.toString('base64');
}

export async function captureWebsite(raw, signal, validate = validateUrl) {
  await validate(raw);
  return withBrowser(signal, browser => Promise.all(viewports.map(view =>
    captureScreen(browser, raw, view, validate))));
}

const ratios = {
  '16:9':[3840,2160], '4:3':[3840,2880], '1:1':[3840,3840],
  '4:5':[3072,3840], '9:16':[2160,3840],
};

export function validScene(state) {
  if (!state || state.videos !== undefined || state.clips !== undefined || typeof state.ratio !== 'string' || !Object.hasOwn(ratios,state.ratio)) return false;
  const within = (n,min,max) => Number.isFinite(n) && n >= min && n <= max;
  if (state.gradient !== undefined && state.gradient !== '' &&
      (typeof state.gradient !== 'string' || !Object.hasOwn(gradients,state.gradient))) return false;
  if (state.entrance !== undefined &&
      (typeof state.entrance !== 'string' || !Object.hasOwn(entrances,state.entrance))) return false;
  if (state.duration !== undefined && !within(state.duration,.5,300)) return false;
  if (!['laptop','phone','pair'].includes(state.device) || typeof state.flip !== 'boolean' ||
      !['push','pull','drift','orbit','scroll','still'].includes(state.motion) ||
      typeof state.background !== 'string' || !/^#[0-9a-f]{6}$/i.test(state.background) ||
      !within(state.scale,30,170) || !within(state.x,-50,50) || !within(state.y,-50,50) ||
      !within(state.shadow,0,100) || !within(state.angle,-45,45) || !within(state.fraction,0,1)) return false;
  if (state.images === undefined) return [0,1,2].includes(state.sample);
  return Array.isArray(state.images) && [1,2].includes(state.images.length) &&
    state.images.every(image => typeof image === 'string' &&
      /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+=*$/i.test(image));
}

const template = `<!doctype html><meta charset="utf-8">
  <link rel="stylesheet" href="/style.css">
  <link rel="stylesheet" href="/editor.css">
  <style>
    body { display:block; margin:0 }
    .canvas { width:100vw; height:100vh; outline:none; box-shadow:none }
  </style>
  <div class="canvas"><div class="scene"></div></div>`;

// This page only renders local, known CSS/JS, fonts and images. Never reopen the website.
export function renderScene(state, signal, render, video = false) {
  const [width,height] = ratios[state.ratio].map(n => video ? n/2 : n);
  return withBrowser(signal, async browser => {
    const page = await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://studio.invalid') return route.abort();
      if (url.pathname === '/') return route.fulfill({contentType:'text/html',body:template});
      if (!/^\/((style|editor)\.css|(editor-scene|ui|hero|motion|finishes)\.js|assets\/[\w-]+\.(webp|woff2|ttf))$/.test(url.pathname)) {
        return route.abort();
      }
      const path = fileURLToPath(new URL('../public' + url.pathname, import.meta.url));
      await route.fulfill({path}).catch(() => route.abort().catch(() => {}));
    });
    await page.goto('http://studio.invalid/');
    await page.evaluate(async data => {
      const {renderStill} = await import('/editor-scene.js');
      await renderStill(data);
    },state);
    return render(page);
  });
}

export function renderPng(state, signal) {
  return renderScene(state,signal,page => page.screenshot({type:'png',timeout:15000}));
}
