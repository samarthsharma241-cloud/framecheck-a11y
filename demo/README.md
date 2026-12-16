# FrameCheck A11y Demo Fixture

This minimal demo demonstrates a clean baseline capture vs. a broken regression state (shifted button, missing image `alt`, and low-contrast text) while masking dynamic `.ad` and `.timestamp` elements.

## 1. Capture Clean Baseline (Exit `0`)

Terminal 1:
```bash
node demo/server.js
```

Terminal 2 (inside `demo/`):
```bash
cd demo
npx framecheck-a11y --update-baseline
npx framecheck-a11y
```

## 2. Trigger Broken State (Exit `2`)

Restart Terminal 1 with `BROKEN=1`:
```bash
BROKEN=1 node demo/server.js
```

Run the audit again in Terminal 2:
```bash
npx framecheck-a11y
```

Open `demo/.framecheck/report.html` in any browser to inspect the red diff bounding boxes, interactive Before/After slider, and axe-core violation table.
