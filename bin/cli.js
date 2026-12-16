#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { captureTargets } from '../src/capture.js';
import { compareImages } from '../src/diff.js';
import { computeExitCode, runAxeAudit, summarizeViolations } from '../src/axe.js';
import { generateReport } from '../src/report.js';

/**
 * Parse CLI arguments. Only `--update-baseline` is supported.
 * @param {string[]} argv
 * @returns {{ updateBaseline: boolean }}
 */
function parseArgs(argv) {
  let updateBaseline = false;
  for (const arg of argv) {
    if (arg === '--update-baseline') {
      updateBaseline = true;
    } else {
      throw new Error(`Unsupported argument "${arg}". Only --update-baseline is supported.`);
    }
  }
  return { updateBaseline };
}

async function main() {
  const cwd = process.cwd();
  const { updateBaseline } = parseArgs(process.argv.slice(2));
  const config = await loadConfig(cwd);

  if (updateBaseline) {
    const captured = await captureTargets(config, { cwd, updateBaseline: true });
    for (const item of captured) {
      console.log(`Updated baseline: ${path.relative(cwd, item.baselinePath)}`);
    }
    console.log(`Captured ${captured.length} baseline screenshot(s).`);
    process.exit(0);
  }

  const a11yByKey = new Map();

  const captured = await captureTargets(config, {
    cwd,
    updateBaseline: false,
    onPageReady: async (page, target) => {
      const key = `${target.slug}::${target.viewport.name}`;
      const violations = await runAxeAudit(page, config.axeAllowlist);
      a11yByKey.set(key, violations);
    },
  });

  const auditResults = [];
  let hasVisualFailure = false;
  let hasA11yViolations = false;
  let maxDiffRatio = 0;
  let visualPassedCount = 0;
  let visualFailedCount = 0;
  const allViolations = [];

  for (const target of captured) {
    const key = `${target.slug}::${target.viewport.name}`;
    const diffPath = path.resolve(cwd, '.framecheck', 'diff', target.slug, `${target.viewport.name}.png`);

    const diff = await compareImages({
      baselinePath: target.baselinePath,
      currentPath: target.currentPath,
      diffPath,
      threshold: config.threshold,
    });

    if (diff.diffRatio > maxDiffRatio) {
      maxDiffRatio = diff.diffRatio;
    }
    if (diff.passed) {
      visualPassedCount += 1;
    } else {
      visualFailedCount += 1;
      hasVisualFailure = true;
    }

    const violations = a11yByKey.get(key) || [];
    if (violations.length > 0) {
      hasA11yViolations = true;
    }
    allViolations.push(...violations);

    auditResults.push({
      url: target.url,
      slug: target.slug,
      viewport: target.viewport,
      paths: {
        baseline: path.relative(cwd, target.baselinePath),
        current: path.relative(cwd, target.currentPath),
        diff: path.relative(cwd, diffPath),
      },
      visual: {
        width: diff.width,
        height: diff.height,
        totalPixels: diff.totalPixels,
        diffPixels: diff.diffPixels,
        diffRatio: diff.diffRatio,
        passed: diff.passed,
        boundingBoxes: diff.boundingBoxes,
      },
      accessibility: {
        violationCount: violations.length,
        countsBySeverity: summarizeViolations(violations),
        violations,
      },
    });
  }

  const exitCode = computeExitCode({ hasVisualFailure, hasA11yViolations });
  const a11yCounts = summarizeViolations(allViolations);

  const output = {
    generatedAt: new Date().toISOString(),
    exitCode,
    summary: {
      passed: exitCode === 0,
      totalTargets: auditResults.length,
      visualPassedCount,
      visualFailedCount,
      maxDiffRatio,
      threshold: config.threshold,
      a11yCounts,
    },
    results: auditResults,
  };

  const resultsPath = path.resolve(cwd, '.framecheck', 'audit-results.json');
  await mkdir(path.dirname(resultsPath), { recursive: true });
  await writeFile(resultsPath, JSON.stringify(output, null, 2), 'utf8');

  const reportPath = await generateReport({ cwd, resultsPath });

  console.log(
    `FrameCheck A11y completed: exit=${exitCode}, maxDiff=${(maxDiffRatio * 100).toFixed(2)}%, a11yViolations=${a11yCounts.total}, report=${path.relative(cwd, reportPath)}`
  );
  process.exit(exitCode);
}

main().catch((err) => {
  console.error(`framecheck-a11y error: ${err.message}`);
  process.exit(1);
});
