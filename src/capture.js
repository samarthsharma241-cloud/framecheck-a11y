import { access, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { urlToSlug } from './config.js';

const FIXED_TIMESTAMP_MS = 1700000000000; // 2023-11-14T22:13:20.000Z
const PRNG_SEED = 0x12345678;

const DISABLE_ANIMATIONS_CSS = `
*, *::before, *::after {
  animation-duration: 0s !important;
  transition-duration: 0s !important;
  animation-delay: 0s !important;
  transition-delay: 0s !important;
}
`.trim();

/**
 * Check whether a file exists on disk.
 * @param {string} filePath
 * @returns {Promise<boolean>}
 */
async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Return the init script injected before page load to freeze Date.now and Math.random.
 * @param {number} fixedTimestamp
 * @param {number} seed
 * @returns {Function}
 */
function deterministicInitScript({ fixedTimestamp, seed }) {
  // Freeze Date.now and no-arg new Date() while preserving Date(value) behavior.
  const OriginalDate = Date;
  class FrozenDate extends OriginalDate {
    constructor(...args) {
      if (args.length === 0) {
        super(fixedTimestamp);
      } else {
        super(...args);
      }
    }
    static now() {
      return fixedTimestamp;
    }
  }
  FrozenDate.UTC = OriginalDate.UTC;
  FrozenDate.parse = OriginalDate.parse;
  globalThis.Date = FrozenDate;

  // Deterministic Mulberry32 PRNG for Math.random.
  let state = seed >>> 0;
  Math.random = function seededRandom() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Capture deterministic screenshots (and optionally run a callback on each settled page).
 *
 * @param {object} config - Loaded auditor configuration.
 * @param {object} [options]
 * @param {string} [options.cwd=process.cwd()] - Working directory for baselines and .framecheck output.
 * @param {boolean} [options.updateBaseline=false] - Write screenshots to ./baselines instead of ./.framecheck/current.
 * @param {Function} [options.onPageReady] - Optional async hook called as onPageReady(page, target) after page settles.
 * @returns {Promise<Array<{ url: string, slug: string, viewport: object, baselinePath: string, currentPath: string, screenshotPath: string }>>}
 */
export async function captureTargets(config, options = {}) {
  const {
    cwd = process.cwd(),
    updateBaseline = false,
    onPageReady = null,
  } = options;

  const browser = await chromium.launch({ headless: true });
  const results = [];

  try {
    for (const url of config.urls) {
      const slug = urlToSlug(url);

      for (const viewport of config.viewports) {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: 1,
        });

        try {
          const page = await context.newPage();

          await page.addInitScript(deterministicInitScript, {
            fixedTimestamp: FIXED_TIMESTAMP_MS,
            seed: PRNG_SEED,
          });

          await page.goto(url, { waitUntil: 'networkidle' });
          await page.waitForLoadState('networkidle');
          await page.evaluate(() => document.fonts.ready);

          await page.addStyleTag({ content: DISABLE_ANIMATIONS_CSS });

          const maskLocators = (config.mask || []).map((selector) => page.locator(selector));

          const baselinePath = path.resolve(cwd, 'baselines', slug, `${viewport.name}.png`);
          const currentPath = path.resolve(cwd, '.framecheck', 'current', slug, `${viewport.name}.png`);
          const screenshotPath = updateBaseline ? baselinePath : currentPath;

          if (!updateBaseline) {
            const hasBaseline = await fileExists(baselinePath);
            if (!hasBaseline) {
              throw new Error(
                `Missing baseline screenshot at ${baselinePath}. Run with --update-baseline first.`
              );
            }
          }

          await mkdir(path.dirname(screenshotPath), { recursive: true });

          await page.screenshot({
            path: screenshotPath,
            fullPage: true,
            mask: maskLocators,
            maskColor: '#000000',
          });

          const target = {
            url,
            slug,
            viewport: { ...viewport },
            baselinePath,
            currentPath,
            screenshotPath,
          };

          if (typeof onPageReady === 'function') {
            await onPageReady(page, target);
          }

          results.push(target);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }

  return results;
}
