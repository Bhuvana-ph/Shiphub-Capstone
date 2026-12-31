import express from 'express';
import { fileURLToPath } from 'node:url';

export const roadRunnerMockApp = express();
roadRunnerMockApp.use(express.json());

const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

roadRunnerMockApp.get('/health', (_req, res) => res.json({ success: true, service: 'Road Runner mock' }));

roadRunnerMockApp.post('/road-runner/v1/estimate', async (req, res) => {
  const expectedToken = process.env.ROAD_RUNNER_API_TOKEN;
  if (!expectedToken || req.get('X-Token') !== expectedToken) {
    return res.status(401).json({ ok: false, message: 'Wrong Road Runner key' });
  }

  const { pickup, drop, grams } = req.body ?? {};
  if (!/^\d{6}$/.test(String(pickup ?? '')) || !/^\d{6}$/.test(String(drop ?? '')) || !Number.isSafeInteger(grams) || grams <= 0) {
    return res.status(400).json({ ok: false, message: 'Invalid estimate input' });
  }

  const mode = process.env.ROAD_RUNNER_MOCK_MODE || 'off';
  if (mode === 'slow') await delay(Number(process.env.ROAD_RUNNER_MOCK_DELAY_MS || 5000));
  if (mode === 'server_error') return res.status(503).json({ ok: false, message: 'Road Runner unavailable' });
  if (mode === 'rate_limited') return res.status(429).json({ ok: false, message: 'Rate limited' });
  if (mode === 'html') return res.status(200).type('html').send('<html><body>upstream proxy error</body></html>');
  if (mode === 'malformed') {
    // Deliberately invalid: price_inr must be a JSON number, but this is text.
    return res.json({ ok: true, options: [{ tier: 'SAVER', price_inr: '89.50', days: '6-8' }] });
  }
  if (mode !== 'off' && mode !== 'slow') return res.status(400).json({ ok: false, message: 'Unknown mock mode' });

  return res.json({
    ok: true,
    options: [
      { tier: 'SAVER', price_inr: 89.5, days: '6-8' },
      { tier: 'RUSH', price_inr: 210, days: '1-2' }
    ]
  });
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4001);
  roadRunnerMockApp.listen(port, () => console.log(`Road Runner mock listening on ${port}`));
}
