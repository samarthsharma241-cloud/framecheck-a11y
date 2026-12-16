import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const cliPath = path.resolve('bin/cli.js');

function runCli(args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

describe('framecheck-a11y end-to-end', () => {
  it('verifies exit codes 0, 1, 2 and generates self-contained report.html', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'framecheck-e2e-'));
    let pageState = 'clean';

    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      if (pageState === 'clean') {
        res.end(`<!doctype html>
<html lang="en">
<head><title>FrameCheck Demo</title></head>
<body style="margin:0;padding:24px;background:#ffffff;color:#111827;font-family:sans-serif">
  <main>
    <h1>Checkout</h1>
    <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Product preview" width="48" height="48" />
    <p>Total due today: $49.00</p>
    <button style="background:#1d4ed8;color:#ffffff;padding:12px 20px;border:0;border-radius:6px">Pay now</button>
  </main>
</body>
</html>`);
      } else if (pageState === 'visual-shift') {
        res.end(`<!doctype html>
<html lang="en">
<head><title>FrameCheck Demo</title></head>
<body style="margin:0;padding:24px;background:#ffffff;color:#111827;font-family:sans-serif">
  <main>
    <h1>Checkout</h1>
    <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Product preview" width="48" height="48" />
    <p>Total due today: $49.00</p>
    <button style="margin-top:96px;background:#1d4ed8;color:#ffffff;padding:12px 20px;border:0;border-radius:6px">Pay now</button>
  </main>
</body>
</html>`);
      } else {
        // Broken state: shifted button + missing image alt + low-contrast text
        res.end(`<!doctype html>
<html lang="en">
<head><title>FrameCheck Demo</title></head>
<body style="margin:0;padding:24px;background:#ffffff;color:#d1d5db;font-family:sans-serif">
  <main>
    <h1>Checkout</h1>
    <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="48" height="48" />
    <p style="color:#d1d5db">Total due today: $49.00</p>
    <button style="margin-top:96px;background:#f3f4f6;color:#d1d5db;padding:12px 20px;border:0;border-radius:6px">Pay now</button>
  </main>
</body>
</html>`);
      }
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    try {
      await writeFile(
        path.join(tmpDir, 'auditor.config.json'),
        JSON.stringify(
          {
            urls: [`http://127.0.0.1:${port}/`],
            viewports: [{ name: 'desktop', width: 800, height: 600 }],
            mask: [],
            threshold: 0.002,
            axeAllowlist: [],
          },
          null,
          2
        )
      );

      // 1. Create baseline from clean page -> exit 0
      pageState = 'clean';
      const updateRes = await runCli(['--update-baseline'], tmpDir);
      assert.equal(updateRes.code, 0, updateRes.stderr + updateRes.stdout);

      // 2. Clean run -> exit 0
      const cleanRes = await runCli([], tmpDir);
      assert.equal(cleanRes.code, 0, cleanRes.stderr + cleanRes.stdout);

      // 3. Visual regression only (shifted button) -> exit 1
      pageState = 'visual-shift';
      const visualRes = await runCli([], tmpDir);
      assert.equal(visualRes.code, 1, visualRes.stderr + visualRes.stdout);

      // 4. Broken page (shifted button + missing alt + low contrast) -> exit 2
      pageState = 'broken';
      const brokenRes = await runCli([], tmpDir);
      assert.equal(brokenRes.code, 2, brokenRes.stderr + brokenRes.stdout);

      const auditJson = JSON.parse(
        await readFile(path.join(tmpDir, '.framecheck', 'audit-results.json'), 'utf8')
      );
      assert.equal(auditJson.exitCode, 2);
      assert.ok(auditJson.summary.maxDiffRatio > 0.002);
      assert.ok(auditJson.results[0].visual.boundingBoxes.length >= 1);

      const violationIds = auditJson.results[0].accessibility.violations.map((v) => v.id);
      assert.ok(violationIds.includes('image-alt'), 'Expected image-alt violation');
      assert.ok(violationIds.includes('color-contrast'), 'Expected color-contrast violation');

      const reportHtml = await readFile(path.join(tmpDir, '.framecheck', 'report.html'), 'utf8');
      assert.ok(reportHtml.includes('FrameCheck A11y Report'));
      assert.ok(reportHtml.includes('data:image/png;base64,'), 'Expected inline base64 PNGs');
      assert.ok(reportHtml.includes('2px solid #ef4444'), 'Expected red diff bounding-box style');
      assert.ok(reportHtml.includes('Before / After Slider'));
      assert.ok(reportHtml.includes('image-alt'));
      assert.ok(reportHtml.includes('color-contrast'));
    } finally {
      server.close();
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
