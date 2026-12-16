import { AxeBuilder } from '@axe-core/playwright';

export const SEVERITY_ORDER = ['critical', 'serious', 'moderate', 'minor'];

const SEVERITY_RANK = new Map(SEVERITY_ORDER.map((level, index) => [level, index]));

/**
 * Filter out allowlisted axe rule IDs, normalize fields, and sort by impact severity.
 *
 * @param {Array<object>} violations - Raw violations from axe-core.
 * @param {string[]} [axeAllowlist=[]] - Rule IDs to ignore.
 * @returns {Array<{
 *   id: string,
 *   impact: string,
 *   description: string,
 *   helpUrl: string,
 *   nodes: Array<{ target: string[], html: string }>
 * }>}
 */
export function filterAndNormalizeViolations(violations = [], axeAllowlist = []) {
  const allowSet = new Set(axeAllowlist);

  return violations
    .filter((v) => !allowSet.has(v.id))
    .map((v) => ({
      id: v.id,
      impact: v.impact || 'minor',
      description: v.description || '',
      helpUrl: v.helpUrl || '',
      nodes: (v.nodes || []).map((node) => ({
        target: Array.isArray(node.target) ? node.target.map(String) : [],
        html: node.html || '',
      })),
    }))
    .sort((a, b) => {
      const rankA = SEVERITY_RANK.has(a.impact) ? SEVERITY_RANK.get(a.impact) : SEVERITY_ORDER.length;
      const rankB = SEVERITY_RANK.has(b.impact) ? SEVERITY_RANK.get(b.impact) : SEVERITY_ORDER.length;
      if (rankA !== rankB) return rankA - rankB;
      return a.id.localeCompare(b.id);
    });
}

/**
 * Count violations grouped by severity level.
 *
 * @param {Array<{ impact: string }>} violations
 * @returns {{ critical: number, serious: number, moderate: number, minor: number, total: number }}
 */
export function summarizeViolations(violations = []) {
  const counts = {
    critical: 0,
    serious: 0,
    moderate: 0,
    minor: 0,
    total: 0,
  };

  for (const v of violations) {
    const level = SEVERITY_RANK.has(v.impact) ? v.impact : 'minor';
    counts[level] += 1;
    counts.total += 1;
  }

  return counts;
}

/**
 * Determine CLI exit code with accessibility failures taking precedence over visual diffs.
 * - 0: All visual diffs <= threshold AND 0 non-allowlisted a11y violations.
 * - 1: Visual diff exceeds threshold (and 0 non-allowlisted a11y violations).
 * - 2: Any non-allowlisted a11y violations exist.
 *
 * @param {object} status
 * @param {boolean} status.hasVisualFailure
 * @param {boolean} status.hasA11yViolations
 * @returns {0 | 1 | 2}
 */
export function computeExitCode({ hasVisualFailure, hasA11yViolations }) {
  if (hasA11yViolations) return 2;
  if (hasVisualFailure) return 1;
  return 0;
}

/**
 * Run axe-core analysis on an already settled Playwright page.
 *
 * @param {import('playwright').Page} page
 * @param {string[]} [axeAllowlist=[]]
 * @returns {Promise<Array<object>>}
 */
export async function runAxeAudit(page, axeAllowlist = []) {
  const axeResults = await new AxeBuilder({ page }).analyze();
  return filterAndNormalizeViolations(axeResults.violations, axeAllowlist);
}
