/**
 * Prerender public tool pages for SEO.
 *
 * Renders the real app in a headless browser (Playwright + Chromium) AFTER
 * `vite build`, then writes the fully-rendered DOM to `dist/<route>/index.html`
 * per route. Firebase Hosting serves a real file before the SPA rewrite, so
 * crawlers and first-time visitors get the tool's own <title>, meta
 * description, canonical, OG tags, JSON-LD and static text without running JS.
 *
 * Hydration safety:
 * - The snapshot is the app's own client-rendered DOM (React produced it), so
 *   it matches what React renders on hydration by construction.
 * - First-launch dialogs are suppressed during the render (pre-seeded storage
 *   flags) so the snapshot matches React's initial render (dialogs closed).
 *   On a real first visit the dialogs still open via effects after hydration.
 * - Static generic <head> duplicates (meta description, OG/Twitter tags,
 *   JSON-LD) are stripped from the snapshot; only react-helmet's per-tool
 *   tags remain, so crawlers see one title/description/canonical.
 *
 * Scope: ONLY public tool pages. Login, checkout/pricing, dashboard, admin
 * and account pages are deliberately NOT prerendered (pure SPA).
 *
 * Usage (run AFTER `vite build`; dist/ must exist):
 *   node scripts/prerender.mjs                 # top-20 rollout list
 *   node scripts/prerender.mjs --all           # every tool URL in the sitemap
 *   node scripts/prerender.mjs --routes /pdf/pdf-to-word,/pdf/merge-pdf
 *
 * Deploy recipe addition (append after validate-seo.mjs):
 *   node scripts/generate-sitemap.mjs && node node_modules/typescript/bin/tsc \
 *     && node node_modules/vite/bin/vite.js build \
 *     && node scripts/generate-sitemap.mjs && node scripts/validate-seo.mjs \
 *     && node scripts/prerender.mjs
 *
 * The script must run after EVERY build: `vite build` wipes dist/, so a
 * deploy without this step ships the plain SPA shell again.
 */
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST = path.join(REPO_ROOT, 'dist');
const BASE_URL = 'https://convertinghub-official.web.app';

// Top-20 rollout: the most-used public tool pages (PDF first, then image,
// converters, video, audio). Full category paths only — the short aliases
// (e.g. /pdf-to-word) stay pure SPA; their canonical points here.
const TOP_ROUTES = [
  '/pdf/pdf-to-word',
  '/pdf/merge-pdf',
  '/pdf/pdf-to-excel',
  '/pdf/compress-pdf',
  '/pdf/jpg-to-pdf',
  '/pdf/pdf-to-png',
  '/pdf/split-pdf',
  '/pdf/editor',
  '/pdf/excel-to-pdf',
  '/pdf/word-to-pdf',
  '/pdf/pdf-to-ppt',
  '/pdf/rotate-pdf',
  '/image-generic/compress',
  '/image-generic/resize',
  '/converters/convert-to-webp',
  '/converters/convert-to-jpg',
  '/video/trim',
  '/video/compress',
  '/audio/extract-audio',
  '/audio/audio-converter'
];

const PORT = Number(process.env.PRERENDER_PORT || 4173);
const GENERIC_TITLE = 'ConvertingHub — Free Online File Converter';

// ---------------------------------------------------------------------------
// Tiny static server that mimics Firebase Hosting for local verification:
// exact file -> <path>/index.html -> /index.html (SPA fallback).
// ---------------------------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json'
};

function serveDist() {
  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      let pathname = decodeURIComponent(url.pathname);
      if (pathname.includes('..')) {
        res.writeHead(400);
        res.end();
        return;
      }
      const candidates = [
        path.join(DIST, pathname),
        path.join(DIST, pathname, 'index.html'),
        path.join(DIST, 'index.html')
      ];
      let file = null;
      for (const c of candidates) {
        if (fs.existsSync(c) && fs.statSync(c).isFile()) {
          file = c;
          break;
        }
      }
      if (!file) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control':
          ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable'
      });
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      res.writeHead(500);
      res.end(String(e));
    }
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve(server)));
}

// Storage flags that keep first-launch dialogs closed during the render, so
// the snapshot matches React's initial render (dialogs open only via effects
// after mount, which is also what happens on a real first visit).
// NOTE: this must be an IIFE string — Playwright evaluates the string as a
// script, so a bare `() => {...}` would only define a function, never run it.
const SUPPRESS_DIALOGS = `(() => {
  try { sessionStorage.setItem('convertinghub_app_open_rating_prompted', 'true'); } catch (e) {}
  try { localStorage.setItem('convertinghub_first_launch_choice', 'dismissed'); } catch (e) {}
})();`;

function normalizeText(s) {
  return (s || '').replace(/\s+/g, ' ').trim();
}

async function waitForTranslations(page, timeoutMs = 60000) {
  // Tool titles come from lazily fetched i18n namespaces; until a namespace
  // loads, t() returns the raw key ("pdf:editor.title"). Poll textContent
  // (cheap, no layout) on a fixed interval — raf polling stalls on busy pages.
  try {
    await page.waitForFunction(
      () =>
        !/[a-z]+:[a-z-]+\.(title|name|description|shortDescription)/i.test(
          document.body.textContent || ''
        ),
      null,
      { timeout: timeoutMs, polling: 500 }
    );
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const args = process.argv.slice(2);
  let routes = TOP_ROUTES;
  if (args.includes('--all')) {
    const sitemap = fs.readFileSync(path.join(REPO_ROOT, 'public', 'sitemap.xml'), 'utf8');
    const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    routes = urls
      .map((u) => u.replace(BASE_URL, ''))
      .filter((p) => p && p !== '/' && !p.startsWith('/blog') && !p.startsWith('/categories/'));
    console.log(`--all: ${routes.length} tool routes from sitemap`);
  }
  const routesArg = args.find((a) => a.startsWith('--routes='));
  if (routesArg) routes = routesArg.slice('--routes='.length).split(',').map((s) => s.trim()).filter(Boolean);

  // Delete stale prerendered files from a previous run first: the local
  // server serves dist/<route>/index.html when it exists, so a stale file
  // (e.g. one rendered with a dialog open) would be re-served and measured
  // instead of the fresh SPA shell.
  for (const route of routes) {
    const stale = path.join(DIST, route, 'index.html');
    if (fs.existsSync(stale)) fs.rmSync(stale, { force: true });
  }

  const server = await serveDist();
  console.log(`Serving ${DIST} at http://127.0.0.1:${PORT}`);
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const results = [];

  try {
    for (const route of routes) {
      const url = `http://127.0.0.1:${PORT}${route}`;
      const result = { route, ok: false };
      try {
        // ---- Pass 1: render the real app and snapshot the DOM ----
        const context = await browser.newContext({
          viewport: { width: 1280, height: 800 },
          colorScheme: 'light'
        });
        await context.addInitScript(SUPPRESS_DIALOGS);
        const page = await context.newPage();
        const consoleErrors = [];
        const pageErrors = [];
        page.on('console', (m) => {
          if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300));
        });
        page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 300)));
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
        // ToolSeoContent's h1 only exists once the lazy tool chunk loaded.
        await page.waitForSelector('h1', { timeout: 45000 });
        // Wait for lazily fetched i18n namespaces — until they load, tool
        // titles render as raw keys ("pdf:editor.title") and the snapshot
        // would ship that key to crawlers.
        const translationsOk = await waitForTranslations(page);
        await page.waitForTimeout(1200); // let Helmet effects + fonts settle

        const head = await page.evaluate(() => {
          const q = (sel) => document.querySelector(sel);
          // Helmet's tags carry data-react-helmet; the static index.html has
          // generic duplicates of the same names — always read Helmet's.
          return {
            title: document.title,
            description:
              q('meta[name="description"][data-react-helmet]')?.getAttribute('content') || '',
            canonical:
              q('link[rel="canonical"][data-react-helmet]')?.getAttribute('href') || '',
            ogTitle:
              q('meta[property="og:title"][data-react-helmet]')?.getAttribute('content') || '',
            h1: q('h1')?.textContent?.trim() || '',
            dialogOpen: !!document.querySelector('[role="dialog"]'),
            ldJsonCount: document.querySelectorAll('script[type="application/ld+json"]').length
          };
        });
        Object.assign(result, head);

        if (!translationsOk) {
          result.error = 'unresolved i18n keys in snapshot (namespace never loaded)';
          results.push(result);
          await context.close();
          continue;
        }

        if (!head.title || head.title === GENERIC_TITLE || !head.h1) {
          result.error = 'rendered page missing tool title/h1';
          results.push(result);
          await context.close();
          continue;
        }

        // Strip static generic <head> duplicates; keep react-helmet's tags.
        await page.evaluate(() => {
          const drop = (sel) => {
            document.querySelectorAll(sel).forEach((el) => {
              if (!el.hasAttribute('data-react-helmet')) el.remove();
            });
          };
          drop('meta[name="description"]:not([data-react-helmet])');
          drop('meta[name="keywords"]:not([data-react-helmet])');
          drop('meta[property^="og:"]:not([data-react-helmet])');
          drop('meta[name^="twitter:"]:not([data-react-helmet])');
          drop('script[type="application/ld+json"]:not([data-react-helmet])');
          drop('link[rel="canonical"]:not([data-react-helmet])');
        });

        const html = await page.evaluate(
          () => '<!DOCTYPE html>\n' + document.documentElement.outerHTML
        );
        const outPath = path.join(DIST, route, 'index.html');
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, html);
        result.bytes = Buffer.byteLength(html);
        result.consoleErrors = consoleErrors;
        result.pageErrors = pageErrors;
        await context.close();

        // ---- Pass 2: hydration check on the prerendered file ----
        // (a) JS enabled: load it, watch for hydration errors. Resource
        // failures (fonts/Iconify/backend in this sandbox) are environmental
        // noise — only hydration-related messages and page errors count.
        const hContext = await browser.newContext({
          viewport: { width: 1280, height: 800 },
          colorScheme: 'light'
        });
        await hContext.addInitScript(SUPPRESS_DIALOGS);
        const hPage = await hContext.newPage();
        const hErrors = [];
        const hPageErrors = [];
        const hFailedRequests = [];
        hPage.on('console', (m) => {
          if (m.type() === 'error') hErrors.push(m.text().slice(0, 300));
        });
        hPage.on('pageerror', (e) => hPageErrors.push(String(e).slice(0, 300)));
        hPage.on('requestfailed', (r) =>
          hFailedRequests.push(`${r.url().slice(0, 90)} :: ${r.failure()?.errorText || ''}`)
        );
        await hPage.goto(url, { waitUntil: 'load', timeout: 60000 });
        // Wait for the lazy tool chunk AND for i18n namespaces to resolve
        // (untranslated keys like "pdf:editor.title" appear until they load).
        await hPage.waitForSelector('h1', { timeout: 45000 });
        const hTranslationsOk = await waitForTranslations(hPage);
        await hPage.waitForTimeout(1500);
        // textContent (not innerText): layout-independent, includes collapsed
        // accordion text in both loads, so the comparison is about content.
        const hydratedText = normalizeText(
          await hPage.evaluate(() => document.getElementById('root')?.textContent || '')
        );
        await hContext.close();

        // (b) JS disabled: the static HTML as a crawler sees it.
        const sContext = await browser.newContext({
          viewport: { width: 1280, height: 800 },
          javaScriptEnabled: false
        });
        const sPage = await sContext.newPage();
        await sPage.goto(url, { waitUntil: 'load', timeout: 60000 });
        const staticText = normalizeText(
          await sPage.evaluate(() => document.getElementById('root')?.textContent || '')
        );
        await sContext.close();

        const hydrationWarnings = [...hErrors, ...hPageErrors].filter((m) =>
          /hydrat|did not match|text content/i.test(m)
        );
        result.hydrationErrors = hydrationWarnings;
        result.resourceWarnings = hErrors.filter((m) => !/hydrat|did not match|text content/i.test(m));
        result.failedRequests = [...new Set(hFailedRequests)];
        result.textMatch = hydratedText === staticText;
        if (!result.textMatch) {
          // Find the first differing word window for the report.
          const a = staticText.split(' ');
          const b = hydratedText.split(' ');
          let i = 0;
          while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
          result.textDiffAt = {
            wordIndex: i,
            static: a.slice(Math.max(0, i - 5), i + 10).join(' '),
            hydrated: b.slice(Math.max(0, i - 5), i + 10).join(' ')
          };
        }
        result.ok =
          result.textMatch &&
          hTranslationsOk &&
          hydrationWarnings.length === 0 &&
          hPageErrors.length === 0;
        result.dropped = !result.ok;
      } catch (e) {
        result.error = String(e).slice(0, 300);
      }
      results.push(result);
      console.log(
        `${result.ok ? 'OK  ' : 'FAIL'} ${route} | title="${(result.title || '').slice(0, 60)}" | h1="${(result.h1 || '').slice(0, 50)}" | textMatch=${result.textMatch} | hydrErr=${(result.hydrationErrors || []).length} | dialog=${result.dialogOpen}`
      );
    }
  } finally {
    await browser.close();
    server.close();
  }

  const okCount = results.filter((r) => r.ok).length;
  console.log(`\nPRERENDER SUMMARY: ${okCount}/${results.length} routes OK`);
  for (const r of results) {
    if ((r.resourceWarnings || []).length > 0 || (r.failedRequests || []).length > 0) {
      console.log(
        `  WARN ${r.route}: ${(r.resourceWarnings || []).length} resource errors (environmental); failed hosts: ${[...new Set((r.failedRequests || []).map((f) => { try { return new URL(f.split(' :: ')[0]).hostname; } catch { return f; } }))].join(', ')}`
      );
    }
  }
  for (const r of results.filter((r) => !r.ok)) {
    console.log(`  DROPPED/FAILED ${r.route}: ${r.error || ''} textMatch=${r.textMatch} dialogOpen=${r.dialogOpen} hydrationErrors=${JSON.stringify(r.hydrationErrors || [])}`);
    if (r.textDiffAt) console.log(`    diff at word ${r.textDiffAt.wordIndex}: static="...${r.textDiffAt.static}..." hydrated="...${r.textDiffAt.hydrated}..."`);
  }
  // Keep the summary machine-readable for the caller.
  fs.writeFileSync(
    path.join(REPO_ROOT, 'scripts', 'prerender-report.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), routes: results }, null, 2)
  );
  console.log('Report written to scripts/prerender-report.json');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
