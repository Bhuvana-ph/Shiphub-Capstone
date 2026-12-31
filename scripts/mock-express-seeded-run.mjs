import { createSeededRandom, deliver } from '../shiphub-api/mock-express-sender.js';

const statuses = [503, 200];
let call = 0;
const result = await deliver('http://mock-express.local/webhooks/carrier/mock-express', {
  event_id: 'seeded-event-1',
  tracking: 'TRK-100',
  status: 'AT_HUB',
  occurred_at: '2026-12-31T10:00:00.000Z'
}, {
  timeoutMs: 1000,
  maxAttempts: 3,
  baseDelayMs: 200,
  maxDelayMs: 1000,
  secret: 'seeded-demo-secret',
  random: createSeededRandom(42),
  sleep: async () => {},
  fetchImpl: async () => {
    const status = statuses[Math.min(call, statuses.length - 1)];
    call += 1;
    return new Response(status === 200 ? '{"success":true}' : 'temporary failure', {
      status,
      headers: { 'content-type': 'application/json' }
    });
  }
});
console.log(`result=${JSON.stringify(result)}`);
