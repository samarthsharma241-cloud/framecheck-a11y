import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { urlToSlug } from '../src/config.js';
import { extractBoundingBoxes, isWithinThreshold, mergeBoundingBoxes } from '../src/diff.js';
import { computeExitCode, filterAndNormalizeViolations, summarizeViolations } from '../src/axe.js';

describe('urlToSlug', () => {
  it('maps root and subpaths deterministically', () => {
    assert.equal(urlToSlug('http://localhost:3000/'), 'home');
    assert.equal(urlToSlug('http://localhost:3000/about'), 'about');
    assert.equal(urlToSlug('http://localhost:3000/pricing/enterprise/'), 'pricing-enterprise');
  });
});

describe('threshold evaluation and exit codes', () => {
  it('passes when diffRatio is less than or equal to threshold', () => {
    assert.equal(isWithinThreshold(0, 0.01), true);
    assert.equal(isWithinThreshold(0.01, 0.01), true);
    assert.equal(isWithinThreshold(0.0101, 0.01), false);
  });

  it('gives accessibility failures precedence over visual failures', () => {
    assert.equal(computeExitCode({ hasVisualFailure: false, hasA11yViolations: false }), 0);
    assert.equal(computeExitCode({ hasVisualFailure: true, hasA11yViolations: false }), 1);
    assert.equal(computeExitCode({ hasVisualFailure: false, hasA11yViolations: true }), 2);
    assert.equal(computeExitCode({ hasVisualFailure: true, hasA11yViolations: true }), 2);
  });
});

describe('bounding-box clustering and merging', () => {
  it('clusters connected differing pixels and merges adjacent boxes', () => {
    const width = 30;
    const height = 20;
    const mask = new Uint8Array(width * height);

    // Cluster 1: 2x2 block at (2, 2)
    mask[2 * width + 2] = 1;
    mask[2 * width + 3] = 1;
    mask[3 * width + 2] = 1;
    mask[3 * width + 3] = 1;

    // Cluster 2: nearby pixel at (6, 3) -> overlaps after padding=2 + mergeGap=1
    mask[3 * width + 6] = 1;

    // Cluster 3: distant pixel at (24, 15) -> stays separate
    mask[15 * width + 24] = 1;

    const boxes = extractBoundingBoxes(mask, width, height, { padding: 2, mergeGap: 1 });
    assert.equal(boxes.length, 2);
    assert.deepEqual(boxes[0], { x: 0, y: 0, width: 9, height: 6 });
    assert.deepEqual(boxes[1], { x: 22, y: 13, width: 5, height: 5 });
  });

  it('merges overlapping boxes cleanly', () => {
    const merged = mergeBoundingBoxes(
      [
        { x: 10, y: 10, width: 20, height: 20 },
        { x: 25, y: 25, width: 20, height: 20 },
        { x: 100, y: 100, width: 10, height: 10 },
      ],
      0
    );
    assert.equal(merged.length, 2);
    assert.deepEqual(merged[0], { x: 10, y: 10, width: 35, height: 35 });
    assert.deepEqual(merged[1], { x: 100, y: 100, width: 10, height: 10 });
  });
});

describe('axeAllowlist filtering and sorting', () => {
  it('filters allowlisted rules and sorts remaining violations by severity', () => {
    const rawViolations = [
      {
        id: 'region',
        impact: 'moderate',
        description: 'All page content should be contained by landmarks',
        helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/region',
        nodes: [{ target: ['div.card'], html: '<div class="card">Hi</div>' }],
      },
      {
        id: 'image-alt',
        impact: 'critical',
        description: 'Images must have alternate text',
        helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/image-alt',
        nodes: [{ target: ['img.hero'], html: '<img class="hero">' }],
      },
      {
        id: 'color-contrast',
        impact: 'serious',
        description: 'Elements must meet minimum color contrast ratio thresholds',
        helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/color-contrast',
        nodes: [{ target: ['p.muted'], html: '<p class="muted">Low</p>' }],
      },
    ];

    const filtered = filterAndNormalizeViolations(rawViolations, ['region']);
    assert.equal(filtered.length, 2);
    assert.deepEqual(
      filtered.map((v) => v.id),
      ['image-alt', 'color-contrast']
    );
    assert.deepEqual(summarizeViolations(filtered), {
      critical: 1,
      serious: 1,
      moderate: 0,
      minor: 0,
      total: 2,
    });
  });
});
