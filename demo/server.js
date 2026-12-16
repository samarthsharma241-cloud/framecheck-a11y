import http from 'node:http';

const port = Number(process.env.PORT || 3000);
const isBroken = process.env.BROKEN === '1';

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });

  const ctaMarginTop = isBroken ? '88px' : '16px';
  const bodyColor = isBroken ? '#cbd5e1' : '#0f172a';
  const btnBg = isBroken ? '#e2e8f0' : '#1d4ed8';
  const btnText = isBroken ? '#cbd5e1' : '#ffffff';
  const imgAlt = isBroken ? '' : 'alt="FrameCheck product badge"';

  res.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>FrameCheck A11y Demo</title>
  <style>
    @keyframes pulse {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.06); }
    }
    body {
      margin: 0;
      padding: 32px;
      font-family: system-ui, -apple-system, sans-serif;
      background: #ffffff;
      color: ${bodyColor};
    }
    .card {
      max-width: 640px;
      margin: 0 auto;
      padding: 24px;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
    }
    .badge-img {
      animation: pulse 2s infinite;
      border-radius: 8px;
      display: block;
      margin-bottom: 16px;
    }
    .meta-row {
      display: flex;
      gap: 12px;
      margin: 12px 0;
      font-size: 0.875rem;
    }
    .ad, .timestamp {
      padding: 4px 8px;
      background: #f1f5f9;
      color: #334155;
      border-radius: 4px;
    }
    .cta-btn {
      margin-top: ${ctaMarginTop};
      background: ${btnBg};
      color: ${btnText};
      border: 0;
      border-radius: 8px;
      padding: 12px 20px;
      font-size: 1rem;
      font-weight: 600;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <main class="card">
    <img class="badge-img" src="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><rect width='64' height='64' rx='12' fill='%231d4ed8'/></svg>" width="64" height="64" ${imgAlt} />
    <h1>FrameCheck Demo Checkout</h1>
    <p>Deterministic visual regression and accessibility verification demo.</p>
    <div class="meta-row">
      <span class="timestamp">Loaded: <span id="ts"></span></span>
      <span class="ad">Promo #<span id="rnd"></span></span>
    </div>
    <button type="button" class="cta-btn">Complete Order</button>
  </main>
  <script>
    document.getElementById('ts').textContent = String(Date.now());
    document.getElementById('rnd').textContent = Math.random().toFixed(4);
  </script>
</body>
</html>`);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Demo server (${isBroken ? 'BROKEN' : 'CLEAN'} mode) listening at http://127.0.0.1:${port}/`);
});
