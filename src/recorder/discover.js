import { validateUrl } from '../utils/validateUrl.js';

const MAX_SITEMAPS = 8;
const MAX_SITEMAP_URLS = 100;
const PAGE_EXCLUSIONS = /\.(?:pdf|zip|png|jpe?g|gif|svg|webp|mp4|mp3|docx?|xlsx?|pptx?)(?:$|\?)/i;
const UNSAFE_PATHS = /(?:logout|signout|delete-account|wp-admin|wp-login|cart\/checkout)/i;

export function normalizeUrl(raw, baseUrl) {
  try {
    const url = new URL(raw, baseUrl);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|mc_cid|mc_eid)/i.test(key)) url.searchParams.delete(key);
    }
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
    return url;
  } catch {
    return null;
  }
}

async function fetchSitemap(url, origin, validateDestination) {
  let current = url;
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (current.origin !== origin) throw new Error('Sitemap redirected outside the website origin.');
    await validateDestination(current.href);
    const response = await fetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: { 'user-agent': 'MogMyURL/1.0 (local website recorder)' },
    });
    if (response.status < 300 || response.status >= 400) {
      const length = Number(response.headers.get('content-length'));
      if (Number.isFinite(length) && length > 2_000_000) {
        await response.body?.cancel();
        throw new Error('Sitemap exceeds the size limit.');
      }
      return response;
    }
    const location = response.headers.get('location');
    if (!location) return response;
    current = new URL(location, current);
  }
  throw new Error('Sitemap redirected too many times.');
}

async function discoverSitemapUrls(startUrl, validateDestination) {
  const found = [];
  const visited = new Set();
  const queue = [
    new URL('/sitemap.xml', startUrl.origin),
    new URL('/sitemap_index.xml', startUrl.origin),
  ];

  while (queue.length && visited.size < MAX_SITEMAPS && found.length < MAX_SITEMAP_URLS) {
    const sitemap = queue.shift();
    if (visited.has(sitemap.href)) continue;
    visited.add(sitemap.href);
    try {
      const response = await fetchSitemap(sitemap, startUrl.origin, validateDestination);
      if (!response.ok) continue;
      const xml = await response.text();
      if (xml.length > 2_000_000) continue;
      const locations = [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map((match) => match[1].trim());
      for (const location of locations) {
        const candidate = normalizeUrl(location, startUrl.href);
        if (!candidate || candidate.origin !== startUrl.origin) continue;
        if (/\.xml(?:$|\?)/i.test(candidate.pathname)) queue.push(candidate);
        else found.push(candidate.href);
        if (found.length >= MAX_SITEMAP_URLS) break;
      }
    } catch {
      // Sitemap files are optional; the homepage link crawl remains the fallback.
    }
  }
  return [...new Set(found)];
}

export async function collectInternalLinks(page, origin) {
  const hrefs = await page.locator('a[href]').evaluateAll((anchors) =>
    anchors.map((anchor) => anchor.href).filter(Boolean),
  ).catch(() => []);

  return [...new Set(hrefs
    .map((href) => normalizeUrl(href, page.url()))
    .filter((url) => url && url.origin === origin)
    .filter((url) => !PAGE_EXCLUSIONS.test(url.pathname))
    .filter((url) => !UNSAFE_PATHS.test(url.pathname))
    .map((url) => url.href))];
}

export async function discoverPages(browser, startUrl, {
  maxPages,
  navigationTimeoutMs,
  validateDestination = validateUrl,
  onProgress = () => {},
}) {
  const pages = [startUrl.href];
  const sitemapUrls = await discoverSitemapUrls(startUrl, validateDestination);
  for (const href of sitemapUrls) {
    if (!pages.includes(href) && pages.length < maxPages) pages.push(href);
  }

  const context = await browser.newContext();
  const page = await context.newPage();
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
  const queue = [startUrl.href, ...sitemapUrls];
  const visited = new Set();
  try {
    while (queue.length && pages.length < maxPages) {
      const current = queue.shift();
      if (visited.has(current)) continue;
      visited.add(current);
      try {
        await validateDestination(current);
        await page.goto(current, { waitUntil: 'domcontentloaded', timeout: navigationTimeoutMs });
        await page.waitForTimeout(300);
        for (const href of await collectInternalLinks(page, startUrl.origin)) {
          if (!pages.includes(href) && pages.length < maxPages) {
            pages.push(href);
            queue.push(href);
          }
        }
      } catch {
        // A broken page should not prevent other discovered pages from being recorded.
      }
      onProgress({ stage: 'discovering', message: `Found ${pages.length} of up to ${maxPages} pages` });
    }
  } finally {
    await context.close();
  }
  return pages;
}
