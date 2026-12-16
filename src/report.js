import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Escape HTML special characters to prevent markup injection in the report.
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Read a PNG file and return a base64 data URI. Returns empty string if missing.
 * @param {string} filePath
 * @returns {Promise<string>}
 */
async function pngToDataUri(filePath) {
  try {
    const buf = await readFile(filePath);
    return `data:image/png;base64,${buf.toString('base64')}`;
  } catch {
    return '';
  }
}

/**
 * Render bounding-box overlay elements positioned proportionally inside the screenshot frame.
 * @param {Array<{ x: number, y: number, width: number, height: number }>} boxes
 * @param {number} imgWidth
 * @param {number} imgHeight
 * @returns {string}
 */
function renderBoundingBoxes(boxes, imgWidth, imgHeight) {
  if (!boxes || boxes.length === 0 || !imgWidth || !imgHeight) return '';
  return boxes
    .map((box, idx) => {
      const left = ((box.x / imgWidth) * 100).toFixed(4);
      const top = ((box.y / imgHeight) * 100).toFixed(4);
      const width = ((box.width / imgWidth) * 100).toFixed(4);
      const height = ((box.height / imgHeight) * 100).toFixed(4);
      return `<div class="diff-bbox" data-bbox-index="${idx}" style="left:${left}%;top:${top}%;width:${width}%;height:${height}%;" title="Diff region #${idx + 1}: ${box.width}x${box.height} at (${box.x}, ${box.y})"></div>`;
    })
    .join('');
}

/**
 * Render the interactive visual diff section for a single URL + viewport result.
 * @param {object} item
 * @param {number} index
 * @param {object} images
 * @returns {string}
 */
function renderTargetCard(item, index, images) {
  const diffPct = (item.visual.diffRatio * 100).toFixed(3);
  const statusBadge = item.visual.passed
    ? '<span class="badge badge-pass">Visual Pass</span>'
    : '<span class="badge badge-fail">Visual Fail</span>';
  const a11yBadge =
    item.accessibility.violationCount === 0
      ? '<span class="badge badge-pass">0 A11y Issues</span>'
      : `<span class="badge badge-critical">${item.accessibility.violationCount} A11y Issue${item.accessibility.violationCount === 1 ? '' : 's'}</span>`;

  const bboxesHtml = renderBoundingBoxes(
    item.visual.boundingBoxes,
    item.visual.width,
    item.visual.height
  );

  const boxCount = item.visual.boundingBoxes.length;

  return `
    <section class="target-card" id="target-${index}">
      <header class="target-header">
        <div class="target-meta">
          <h2>${escapeHtml(item.url)}</h2>
          <div class="target-sub">
            <span class="chip">${escapeHtml(item.viewport.name)} (${item.viewport.width}×${item.viewport.height})</span>
            <span class="chip">Diff: <strong>${diffPct}%</strong> (${item.visual.diffPixels.toLocaleString()} / ${item.visual.totalPixels.toLocaleString()} px)</span>
            <span class="chip">Regions: <strong>${boxCount}</strong></span>
          </div>
        </div>
        <div class="target-badges">
          ${statusBadge}
          ${a11yBadge}
        </div>
      </header>

      <div class="viewer-toolbar" data-viewer-id="${index}">
        <div class="mode-tabs" role="tablist" aria-label="Visual comparison mode">
          <button type="button" class="mode-btn active" data-mode="side-by-side" data-target="${index}">Side-by-Side</button>
          <button type="button" class="mode-btn" data-mode="overlay" data-target="${index}">Diff Overlay</button>
          <button type="button" class="mode-btn" data-mode="slider" data-target="${index}">Before / After Slider</button>
        </div>
        <label class="bbox-toggle">
          <input type="checkbox" class="bbox-checkbox" data-target="${index}" checked />
          Show Diff Bounding Boxes (${boxCount})
        </label>
      </div>

      <div class="viewer-body show-bboxes" id="viewer-${index}">
        <!-- Mode 1: Side-by-Side -->
        <div class="view-panel active" data-panel="side-by-side">
          <div class="side-grid">
            <figure class="img-panel">
              <figcaption>Baseline</figcaption>
              <div class="img-stage">
                <img src="${images.baseline}" alt="Baseline screenshot for ${escapeHtml(item.url)} (${escapeHtml(item.viewport.name)})" />
              </div>
            </figure>
            <figure class="img-panel">
              <figcaption>Current</figcaption>
              <div class="img-stage">
                <img src="${images.current}" alt="Current screenshot for ${escapeHtml(item.url)} (${escapeHtml(item.viewport.name)})" />
                <div class="bbox-layer">${bboxesHtml}</div>
              </div>
            </figure>
            <figure class="img-panel">
              <figcaption>Pixel Diff</figcaption>
              <div class="img-stage">
                <img src="${images.diff}" alt="Pixel diff screenshot for ${escapeHtml(item.url)} (${escapeHtml(item.viewport.name)})" />
                <div class="bbox-layer">${bboxesHtml}</div>
              </div>
            </figure>
          </div>
        </div>

        <!-- Mode 2: Diff Overlay -->
        <div class="view-panel" data-panel="overlay">
          <div class="overlay-controls">
            <label>Diff Overlay Opacity: <input type="range" min="0" max="100" value="85" class="overlay-opacity" data-target="${index}" /></label>
          </div>
          <div class="img-stage centered-stage">
            <img src="${images.current}" alt="Current base layer" class="base-img" />
            <img src="${images.diff}" alt="Diff overlay layer" class="overlay-diff-img" id="overlay-diff-${index}" style="opacity:0.85;" />
            <div class="bbox-layer">${bboxesHtml}</div>
          </div>
        </div>

        <!-- Mode 3: Interactive Before/After Slider -->
        <div class="view-panel" data-panel="slider">
          <div class="slider-wrapper" data-slider="${index}">
            <div class="slider-stage" id="slider-stage-${index}">
              <img src="${images.current}" alt="After (Current)" class="slider-after" />
              <div class="bbox-layer">${bboxesHtml}</div>
              <div class="slider-before-clip" id="slider-clip-${index}" style="clip-path: inset(0 50% 0 0);">
                <img src="${images.baseline}" alt="Before (Baseline)" class="slider-before" />
              </div>
              <div class="slider-divider" id="slider-divider-${index}" style="left:50%;">
                <span class="slider-handle" aria-hidden="true">↔</span>
              </div>
              <span class="slider-label slider-label-left">Baseline</span>
              <span class="slider-label slider-label-right">Current</span>
            </div>
            <input type="range" min="0" max="100" value="50" class="slider-range" data-target="${index}" aria-label="Before and After comparison slider" />
          </div>
        </div>
      </div>
    </section>
  `;
}

/**
 * Flatten and render the sorted Accessibility Violations Table across all targets.
 * @param {Array<object>} results
 * @returns {string}
 */
function renderAccessibilityTable(results) {
  const severityRank = { critical: 0, serious: 1, moderate: 2, minor: 3 };
  const rows = [];

  for (const target of results) {
    for (const violation of target.accessibility.violations) {
      const nodes = violation.nodes && violation.nodes.length > 0
        ? violation.nodes
        : [{ target: ['(document)'], html: '' }];

      for (const node of nodes) {
        rows.push({
          url: target.url,
          viewport: target.viewport.name,
          id: violation.id,
          impact: violation.impact || 'minor',
          description: violation.description,
          helpUrl: violation.helpUrl,
          selector: (node.target || []).join(' '),
          html: node.html || '',
        });
      }
    }
  }

  rows.sort((a, b) => {
    const rA = severityRank[a.impact] ?? 4;
    const rB = severityRank[b.impact] ?? 4;
    if (rA !== rB) return rA - rB;
    return a.id.localeCompare(b.id);
  });

  if (rows.length === 0) {
    return `
      <section class="a11y-section">
        <h2>Accessibility Audit</h2>
        <div class="empty-a11y">No non-allowlisted accessibility violations detected across all audited URLs and viewports.</div>
      </section>
    `;
  }

  const bodyRows = rows
    .map(
      (row) => `
      <tr>
        <td><span class="impact-badge impact-${escapeHtml(row.impact)}">${escapeHtml(row.impact)}</span></td>
        <td>
          <div class="rule-id">${escapeHtml(row.id)}</div>
          <div class="rule-desc">${escapeHtml(row.description)}</div>
        </td>
        <td>
          <div class="target-loc">${escapeHtml(row.url)}</div>
          <div class="chip">${escapeHtml(row.viewport)}</div>
        </td>
        <td><code class="code-inline">${escapeHtml(row.selector)}</code></td>
        <td><pre class="code-snippet"><code>${escapeHtml(row.html)}</code></pre></td>
        <td><a class="help-link" href="${escapeHtml(row.helpUrl)}" target="_blank" rel="noopener noreferrer">Docs ↗</a></td>
      </tr>
    `
    )
    .join('');

  return `
    <section class="a11y-section">
      <h2>Accessibility Violations (${rows.length} offending element${rows.length === 1 ? '' : 's'})</h2>
      <div class="table-wrap">
        <table class="a11y-table">
          <thead>
            <tr>
              <th>Severity</th>
              <th>Rule &amp; Description</th>
              <th>Page / Viewport</th>
              <th>CSS Selector</th>
              <th>HTML Snippet</th>
              <th>Reference</th>
            </tr>
          </thead>
          <tbody>
            ${bodyRows}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

/**
 * Generate a self-contained HTML report from ./.framecheck/audit-results.json.
 *
 * @param {object} [options]
 * @param {string} [options.cwd=process.cwd()]
 * @param {string} [options.resultsPath]
 * @param {string} [options.reportPath]
 * @returns {Promise<string>} Absolute path to generated report.html
 */
export async function generateReport(options = {}) {
  const cwd = options.cwd || process.cwd();
  const resultsPath = options.resultsPath || path.resolve(cwd, '.framecheck', 'audit-results.json');
  const reportPath = options.reportPath || path.resolve(cwd, '.framecheck', 'report.html');

  const rawJson = await readFile(resultsPath, 'utf8');
  const data = JSON.parse(rawJson);

  const uniqueViewports = [...new Set(data.results.map((r) => `${r.viewport.name} (${r.viewport.width}×${r.viewport.height})`))];

  const cardsHtml = [];
  for (let i = 0; i < data.results.length; i++) {
    const item = data.results[i];
    const [baseline, current, diff] = await Promise.all([
      pngToDataUri(path.resolve(cwd, item.paths.baseline)),
      pngToDataUri(path.resolve(cwd, item.paths.current)),
      pngToDataUri(path.resolve(cwd, item.paths.diff)),
    ]);
    cardsHtml.push(renderTargetCard(item, i, { baseline, current, diff }));
  }

  const a11yTableHtml = renderAccessibilityTable(data.results);
  const { summary, exitCode, generatedAt } = data;
  const overallBadge =
    exitCode === 0
      ? '<span class="overall-badge overall-pass">PASSED</span>'
      : '<span class="overall-badge overall-fail">FAILED</span>';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>FrameCheck A11y Report</title>
  <style>
    :root {
      --bg: #0f172a;
      --surface: #1e293b;
      --surface-alt: #0b1220;
      --border: #334155;
      --text: #f8fafc;
      --muted: #94a3b8;
      --pass: #22c55e;
      --fail: #ef4444;
      --critical: #ef4444;
      --serious: #f97316;
      --moderate: #eab308;
      --minor: #38bdf8;
      --accent: #3b82f6;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      line-height: 1.5;
    }
    .container { max-width: 1400px; margin: 0 auto; }
    .summary-banner {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px 24px;
      margin-bottom: 24px;
    }
    .summary-top {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      margin-bottom: 16px;
    }
    .summary-top h1 { margin: 0; font-size: 1.5rem; }
    .timestamp { color: var(--muted); font-size: 0.85rem; }
    .overall-badge {
      padding: 6px 14px;
      border-radius: 999px;
      font-weight: 700;
      font-size: 0.9rem;
      letter-spacing: 0.04em;
    }
    .overall-pass { background: rgba(34, 197, 94, 0.18); color: #4ade80; border: 1px solid #22c55e; }
    .overall-fail { background: rgba(239, 68, 68, 0.18); color: #f87171; border: 1px solid #ef4444; }
    .metrics-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
    }
    .metric-box {
      background: var(--surface-alt);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px 14px;
    }
    .metric-label { font-size: 0.78rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .metric-value { font-size: 1.25rem; font-weight: 700; margin-top: 4px; }
    .severity-pills { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
    .sev-pill { font-size: 0.78rem; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: #1e293b; border: 1px solid var(--border); }
    .sev-critical { color: #fca5a5; border-color: var(--critical); }
    .sev-serious { color: #fdba74; border-color: var(--serious); }
    .sev-moderate { color: #fde047; border-color: var(--moderate); }
    .sev-minor { color: #7dd3fc; border-color: var(--minor); }

    .target-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      margin-bottom: 24px;
      overflow: hidden;
    }
    .target-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 16px 20px;
      border-bottom: 1px solid var(--border);
    }
    .target-meta h2 { margin: 0 0 6px; font-size: 1.1rem; word-break: break-all; }
    .target-sub { display: flex; flex-wrap: wrap; gap: 8px; }
    .chip {
      display: inline-block;
      background: var(--surface-alt);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 2px 8px;
      font-size: 0.8rem;
      color: var(--muted);
    }
    .target-badges { display: flex; gap: 8px; flex-wrap: wrap; }
    .badge {
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 600;
    }
    .badge-pass { background: rgba(34, 197, 94, 0.16); color: #4ade80; border: 1px solid rgba(34, 197, 94, 0.5); }
    .badge-fail, .badge-critical { background: rgba(239, 68, 68, 0.16); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.5); }

    .viewer-toolbar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 10px 20px;
      background: var(--surface-alt);
      border-bottom: 1px solid var(--border);
    }
    .mode-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
    .mode-btn {
      background: transparent;
      color: var(--muted);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 6px 12px;
      font-size: 0.85rem;
      cursor: pointer;
    }
    .mode-btn.active {
      background: var(--accent);
      color: #ffffff;
      border-color: var(--accent);
      font-weight: 600;
    }
    .bbox-toggle { font-size: 0.85rem; color: var(--muted); display: flex; align-items: center; gap: 6px; cursor: pointer; }

    .viewer-body { padding: 16px 20px; }
    .view-panel { display: none; }
    .view-panel.active { display: block; }
    .side-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 16px;
    }
    .img-panel { margin: 0; }
    .img-panel figcaption { font-size: 0.82rem; color: var(--muted); margin-bottom: 6px; font-weight: 600; }
    .img-stage {
      position: relative;
      display: inline-block;
      width: 100%;
      border: 1px solid var(--border);
      border-radius: 6px;
      overflow: hidden;
      background: #020617;
    }
    .img-stage img { display: block; width: 100%; height: auto; }
    .centered-stage { max-width: 960px; margin: 0 auto; display: block; }
    .overlay-controls { margin-bottom: 10px; font-size: 0.85rem; color: var(--muted); }
    .overlay-diff-img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
      pointer-events: none;
    }
    .bbox-layer {
      position: absolute;
      inset: 0;
      pointer-events: none;
      display: none;
    }
    .viewer-body.show-bboxes .bbox-layer { display: block; }
    .diff-bbox {
      position: absolute;
      border: 2px solid #ef4444;
      background: rgba(239, 68, 68, 0.12);
      pointer-events: none;
    }

    .slider-wrapper { max-width: 960px; margin: 0 auto; }
    .slider-stage {
      position: relative;
      border: 1px solid var(--border);
      border-radius: 6px;
      overflow: hidden;
      user-select: none;
      cursor: ew-resize;
      background: #020617;
    }
    .slider-stage img { display: block; width: 100%; height: auto; pointer-events: none; }
    .slider-before-clip { position: absolute; inset: 0; pointer-events: none; }
    .slider-divider {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 2px;
      background: #3b82f6;
      transform: translateX(-50%);
      pointer-events: none;
    }
    .slider-handle {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      background: #3b82f6;
      color: #fff;
      width: 30px;
      height: 30px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.85rem;
      font-weight: 700;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
    }
    .slider-label {
      position: absolute;
      top: 10px;
      padding: 2px 8px;
      font-size: 0.75rem;
      font-weight: 600;
      background: rgba(15, 23, 42, 0.8);
      border: 1px solid var(--border);
      border-radius: 4px;
      pointer-events: none;
    }
    .slider-label-left { left: 10px; }
    .slider-label-right { right: 10px; }
    .slider-range { width: 100%; margin-top: 10px; }

    .a11y-section {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px;
    }
    .a11y-section h2 { margin-top: 0; font-size: 1.2rem; }
    .empty-a11y {
      padding: 16px;
      border-radius: 8px;
      background: rgba(34, 197, 94, 0.12);
      border: 1px solid rgba(34, 197, 94, 0.4);
      color: #86efac;
    }
    .table-wrap { overflow-x: auto; }
    .a11y-table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
    .a11y-table th, .a11y-table td {
      padding: 10px 12px;
      text-align: left;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    .a11y-table th { color: var(--muted); font-weight: 600; background: var(--surface-alt); }
    .impact-badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
    }
    .impact-critical { background: rgba(239, 68, 68, 0.2); color: #fca5a5; border: 1px solid var(--critical); }
    .impact-serious { background: rgba(249, 115, 22, 0.2); color: #fdba74; border: 1px solid var(--serious); }
    .impact-moderate { background: rgba(234, 179, 8, 0.2); color: #fde047; border: 1px solid var(--moderate); }
    .impact-minor { background: rgba(56, 189, 248, 0.2); color: #7dd3fc; border: 1px solid var(--minor); }
    .rule-id { font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .rule-desc { color: var(--muted); font-size: 0.82rem; margin-top: 2px; }
    .target-loc { font-size: 0.82rem; word-break: break-all; margin-bottom: 4px; }
    .code-inline, .code-snippet {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.78rem;
      background: var(--surface-alt);
      border: 1px solid var(--border);
      border-radius: 4px;
    }
    .code-inline { padding: 2px 6px; word-break: break-all; }
    .code-snippet {
      margin: 0;
      padding: 8px;
      max-width: 340px;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .help-link { color: #60a5fa; text-decoration: none; font-weight: 600; white-space: nowrap; }
    .help-link:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <main class="container">
    <section class="summary-banner">
      <div class="summary-top">
        <div>
          <h1>FrameCheck A11y Report</h1>
          <div class="timestamp">Generated ${escapeHtml(generatedAt)}</div>
        </div>
        <div>${overallBadge}</div>
      </div>

      <div class="metrics-grid">
        <div class="metric-box">
          <div class="metric-label">Exit Code</div>
          <div class="metric-value">${exitCode}</div>
        </div>
        <div class="metric-box">
          <div class="metric-label">Viewports Tested</div>
          <div class="metric-value">${uniqueViewports.length} (${summary.totalTargets} checks)</div>
        </div>
        <div class="metric-box">
          <div class="metric-label">Max Visual Diff</div>
          <div class="metric-value">${(summary.maxDiffRatio * 100).toFixed(3)}% <span class="timestamp">(limit ${(summary.threshold * 100).toFixed(2)}%)</span></div>
        </div>
        <div class="metric-box">
          <div class="metric-label">A11y Violations</div>
          <div class="metric-value">${summary.a11yCounts.total}</div>
          <div class="severity-pills">
            <span class="sev-pill sev-critical">Critical: ${summary.a11yCounts.critical}</span>
            <span class="sev-pill sev-serious">Serious: ${summary.a11yCounts.serious}</span>
            <span class="sev-pill sev-moderate">Moderate: ${summary.a11yCounts.moderate}</span>
            <span class="sev-pill sev-minor">Minor: ${summary.a11yCounts.minor}</span>
          </div>
        </div>
      </div>
    </section>

    ${cardsHtml.join('\n')}
    ${a11yTableHtml}
  </main>

  <script>
    (function () {
      document.querySelectorAll('.mode-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var targetId = btn.getAttribute('data-target');
          var mode = btn.getAttribute('data-mode');
          var toolbar = document.querySelector('.viewer-toolbar[data-viewer-id="' + targetId + '"]');
          var viewer = document.getElementById('viewer-' + targetId);

          toolbar.querySelectorAll('.mode-btn').forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');

          viewer.querySelectorAll('.view-panel').forEach(function (p) {
            p.classList.toggle('active', p.getAttribute('data-panel') === mode);
          });
        });
      });

      document.querySelectorAll('.bbox-checkbox').forEach(function (checkbox) {
        checkbox.addEventListener('change', function () {
          var targetId = checkbox.getAttribute('data-target');
          var viewer = document.getElementById('viewer-' + targetId);
          viewer.classList.toggle('show-bboxes', checkbox.checked);
        });
      });

      document.querySelectorAll('.overlay-opacity').forEach(function (input) {
        input.addEventListener('input', function () {
          var targetId = input.getAttribute('data-target');
          var diffImg = document.getElementById('overlay-diff-' + targetId);
          if (diffImg) diffImg.style.opacity = String(Number(input.value) / 100);
        });
      });

      function updateSlider(targetId, pct) {
        var clamped = Math.max(0, Math.min(100, pct));
        var clip = document.getElementById('slider-clip-' + targetId);
        var divider = document.getElementById('slider-divider-' + targetId);
        var range = document.querySelector('.slider-range[data-target="' + targetId + '"]');
        if (clip) clip.style.clipPath = 'inset(0 ' + (100 - clamped) + '% 0 0)';
        if (divider) divider.style.left = clamped + '%';
        if (range) range.value = String(Math.round(clamped));
      }

      document.querySelectorAll('.slider-range').forEach(function (range) {
        range.addEventListener('input', function () {
          updateSlider(range.getAttribute('data-target'), Number(range.value));
        });
      });

      document.querySelectorAll('.slider-wrapper').forEach(function (wrapper) {
        var targetId = wrapper.getAttribute('data-slider');
        var stage = document.getElementById('slider-stage-' + targetId);
        var dragging = false;

        function setFromPointer(clientX) {
          var rect = stage.getBoundingClientRect();
          if (rect.width <= 0) return;
          var pct = ((clientX - rect.left) / rect.width) * 100;
          updateSlider(targetId, pct);
        }

        stage.addEventListener('pointerdown', function (e) {
          dragging = true;
          stage.setPointerCapture(e.pointerId);
          setFromPointer(e.clientX);
        });
        stage.addEventListener('pointermove', function (e) {
          if (!dragging) return;
          setFromPointer(e.clientX);
        });
        stage.addEventListener('pointerup', function () { dragging = false; });
        stage.addEventListener('pointercancel', function () { dragging = false; });
      });
    })();
  </script>
</body>
</html>
`;

  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, html, 'utf8');
  return reportPath;
}
