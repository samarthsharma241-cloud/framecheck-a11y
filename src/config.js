import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_CONFIG = {
  urls: ['http://localhost:3000/'],
  viewports: [
    { name: 'desktop', width: 1280, height: 800 },
    { name: 'mobile', width: 390, height: 844 },
  ],
  mask: ['.ad', '.timestamp'],
  threshold: 0.01,
  axeAllowlist: [],
};

/**
 * Load and validate auditor.config.json from the working directory.
 * @param {string} [cwd=process.cwd()]
 * @returns {Promise<object>}
 */
export async function loadConfig(cwd = process.cwd()) {
  const configPath = path.resolve(cwd, 'auditor.config.json');
  let raw;
  try {
    raw = await readFile(configPath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(`Missing auditor.config.json in ${cwd}`);
    }
    throw err;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in ${configPath}: ${err.message}`);
  }

  const config = {
    urls: Array.isArray(parsed.urls) ? parsed.urls : DEFAULT_CONFIG.urls,
    viewports: Array.isArray(parsed.viewports) ? parsed.viewports : DEFAULT_CONFIG.viewports,
    mask: Array.isArray(parsed.mask) ? parsed.mask : [],
    threshold: typeof parsed.threshold === 'number' ? parsed.threshold : DEFAULT_CONFIG.threshold,
    axeAllowlist: Array.isArray(parsed.axeAllowlist) ? parsed.axeAllowlist : [],
  };

  if (config.urls.length === 0) {
    throw new Error('auditor.config.json: "urls" must be a non-empty array.');
  }
  if (config.viewports.length === 0) {
    throw new Error('auditor.config.json: "viewports" must be a non-empty array.');
  }
  for (const vp of config.viewports) {
    if (!vp?.name || typeof vp.width !== 'number' || typeof vp.height !== 'number') {
      throw new Error('auditor.config.json: each viewport must have name, width, and height.');
    }
  }
  if (config.threshold < 0 || config.threshold > 1 || Number.isNaN(config.threshold)) {
    throw new Error('auditor.config.json: "threshold" must be a number between 0 and 1.');
  }

  return config;
}

/**
 * Convert a URL string into a deterministic filesystem-safe slug.
 * Examples: "http://localhost:3000/" -> "home", "http://localhost:3000/about" -> "about"
 * @param {string} urlString
 * @returns {string}
 */
export function urlToSlug(urlString) {
  const parsed = new URL(urlString);
  const cleanPath = parsed.pathname.replace(/^\/+|\/+$/g, '');
  const base = cleanPath === '' ? 'home' : cleanPath;
  const queryPart = parsed.search ? `_${parsed.search.slice(1)}` : '';
  return `${base}${queryPart}`
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'home';
}
