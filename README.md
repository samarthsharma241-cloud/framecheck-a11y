# framecheck-a11y

A fast, configurable CLI tool to audit web interfaces and frames for deterministic visual regression and accessibility (`a11y`) issues, powered by headless Chromium, `pixelmatch`, `pngjs`, and `@axe-core/playwright`.

## Quick Start

Run directly without installing:
```bash
npx github:samarthsharma241-cloud/framecheck-a11y
```

Or install globally:
```bash
npm install -g github:samarthsharma241-cloud/framecheck-a11y
```

## Setup & Usage

1. Install Playwright's Chromium binary (if not already installed):

```bash
npx playwright install chromium
```

2. Add an `auditor.config.json` file in your project root:

```json
{
  "urls": ["http://localhost:3000/"],
  "viewports": [
    { "name": "desktop", "width": 1280, "height": 800 },
    { "name": "mobile", "width": 390, "height": 844 }
  ],
  "mask": [".ad", ".timestamp"],
  "threshold": 0.01,
  "axeAllowlist": []
}
```

3. Capture baselines from a known-good state:

```bash
npx framecheck-a11y --update-baseline
```

4. Run visual diff + accessibility audits (zero flags required):

```bash
npx framecheck-a11y
```

Outputs are written to:
- `./baselines/<slug>/<viewport>.png` (baseline screenshots)
- `./.framecheck/current/<slug>/<viewport>.png` (latest captures)
- `./.framecheck/diff/<slug>/<viewport>.png` (raw pixel diffs)
- `./.framecheck/audit-results.json` (structured diff + axe-core JSON)
- `./.framecheck/report.html` (standalone self-contained report with embedded base64 PNGs)

---

## Configuration (`auditor.config.json`)

| Field | Type | Description |
| :--- | :--- | :--- |
| `urls` | `string[]` | List of URLs to audit. Deterministic slugs are generated from paths (`/` -> `home`, `/about` -> `about`). |
| `viewports` | `{ name, width, height }[]` | Viewport presets tested for every URL. |
| `mask` | `string[]` | CSS selectors masked with solid `#000000` fill during screenshots to suppress dynamic content. |
| `threshold` | `number` | Maximum allowed `diffPixels / totalPixels` ratio (`0.01` = 1%). |
| `axeAllowlist` | `string[]` | Array of axe-core rule IDs (e.g. `["region"]`) excluded from failure checks. |

Only one CLI flag is supported: `--update-baseline`.

---

## Flakiness Controls

To ensure pixel-identical screenshots across CI runs, `framecheck-a11y` enforces:
- **Frozen Clock & Seeded PRNG:** `page.addInitScript` freezes `Date.now()` / no-arg `new Date()` to a fixed timestamp and replaces `Math.random()` with a deterministic Mulberry32 PRNG before page scripts run.
- **Network & Font Settlement:** Waits for `networkidle` and `await page.evaluate(() => document.fonts.ready)` before capture.
- **Animation & Transition Freeze:** Injects `*, *::before, *::after { animation-duration: 0s !important; transition-duration: 0s !important; animation-delay: 0s !important; transition-delay: 0s !important; }`.
- **Element Masking:** Applies Playwright's `mask` locator option with solid `#000000` fill for all selectors in `config.mask`.

---

## Exit Codes

| Exit Code | Meaning |
| :---: | :--- |
| `0` | All visual diffs are `<= config.threshold` **and** `0` non-allowlisted accessibility violations exist. |
| `1` | Visual diff exceeds `config.threshold` (with `0` non-allowlisted accessibility violations). |
| `2` | Any non-allowlisted accessibility violations exist (takes precedence over visual diffs so CI catches broken accessibility immediately). |

---

## GitHub Actions CI

See [`.github/workflows/audit.yml`](.github/workflows/audit.yml) for a ready-to-use Pull Request workflow that:
1. Runs `npx framecheck-a11y`.
2. Uploads `.framecheck/report.html` via `actions/upload-artifact@v4` (`if: always()`).
3. Posts or updates a sticky PR summary comment via `actions/github-script@v7` with visual diff percentages, accessibility counts by severity, exit code status, and artifact download instructions.

---

## Failing Report Preview

The generated `.framecheck/report.html` includes a summary banner, Side-by-Side / Diff Overlay / draggable Before-After Slider views with `2px solid #ef4444` diff bounding boxes, and a severity-sorted Accessibility Violations table.

```markdown
<!-- Replace with a screenshot from ./.framecheck/report.html after running the demo in BROKEN=1 mode -->
![FrameCheck A11y Failing Report](./docs/failing-report-preview.png)
```

Try the included [`demo/`](./demo/README.md) fixture to generate a live failing report locally.
