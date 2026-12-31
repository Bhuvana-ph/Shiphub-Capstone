import test from 'node:test';
import assert from 'node:assert/strict';
import { createCarrierWebhookReceiver } from '../webhooks/carrierWebhookReceiver.js';
import { createSeededRandom, deliver } from '../mock-express-sender.js';

const baseEvent = (overrides = {}) => ({
  event_id: 'evt-1', tracking: 'TRK-1', status: 'AT_HUB',
  occurred_at: '2026-12-31T10:00:00.000Z', ...overrides
});

function createHarness({ state = 'picked_up', lastEventAt = null, failApply = 0, failClaim = 0, tracking = 'TRK-1' } = {}) {
  const claims = new Map();
  const order = {
    id: 'ORD-1', trackingNumber: tracking, status: 'Shipped', shipmentState: state,
    failedDeliveryAttempts: 0, lastCarrierEventAt: lastEventAt, shipmentHistory: []
  };
  const notifications = [];
  const repository = {
    claims, order,
    async claim({ carrier, event }) {
      if (failClaim > 0) {
        failClaim -= 1;
        throw new Error('temporary storage failure');
      }
      const key = `${carrier}:${event.event_id}`;
      if (claims.has(key)) return { claimed: false, key, state: claims.get(key) };
      claims.set(key, 'processing');
      return { claimed: true, key };
    },
    async findShipment(trackingNumber) {
      return order.trackingNumber === trackingNumber ? order : null;
    },
    async applyEvent({ shipment, event, expectedState, nextState, occurredAt, failedDeliveryAttempts }) {
      if (failApply > 0) {
        failApply -= 1;
        throw new Error('temporary storage failure');
      }
      if (shipment.shipmentState !== expectedState) return { applied: false };
      if (shipment.lastCarrierEventAt && shipment.lastCarrierEventAt >= occurredAt) return { stale: true };
      shipment.shipmentState = nextState;
      shipment.failedDeliveryAttempts = failedDeliveryAttempts;
      shipment.lastCarrierEventAt = occurredAt;
      shipment.shipmentHistory.push({
        eventId: event.event_id, carrier: 'mock-express', status: event.status,
        shipmentState: nextState, occurredAt
      });
      return { applied: true, shipment };
    },
    async finishClaim(key, state) { claims.set(key, state); },
    async releaseClaim(key) { claims.delete(key); }
  };
  const receiver = createCarrierWebhookReceiver({
    secret: 'test-secret', repository,
    notify: async ({ event, shipment, nextState }) => {
      notifications.push({ eventId: event.event_id, tracking: shipment.trackingNumber, state: nextState });
    }
  });
  const send = (event, secret = 'test-secret') => receiver({
    headers: { 'x-carrier-secret': secret }, body: event
  });
  return { send, repository, notifications };
}

test('same event received twice changes history and notifications once', async () => {
  const harness = createHarness();
  assert.equal((await harness.send(baseEvent())).status, 200);
  assert.equal((await harness.send(baseEvent())).status, 200);
  assert.equal(harness.repository.order.shipmentState, 'in_transit');
  assert.equal(harness.repository.order.shipmentHistory.length, 1);
  assert.equal(harness.notifications.length, 1);
});

test('replay of an earlier event does not reverse shipment state', async () => {
  const harness = createHarness();
  await harness.send(baseEvent());
  const replay = await harness.send(baseEvent({
    event_id: 'evt-earlier', status: 'COLLECTED', occurred_at: '2026-12-31T09:59:00.000Z'
  }));
  assert.equal(replay.status, 200);
  assert.equal(replay.body.ignored, 'stale');
  assert.equal(harness.repository.order.shipmentState, 'in_transit');
  assert.equal(harness.repository.order.shipmentHistory.length, 1);
  assert.equal(harness.notifications.length, 1);
});

test('a new event id with an older timestamp changes no history or notifications', async () => {
  const harness = createHarness({ state: 'in_transit', lastEventAt: new Date('2026-12-31T10:00:00.000Z') });
  const result = await harness.send(baseEvent({ event_id: 'evt-old-id', status: 'COLLECTED' }));
  assert.equal(result.status, 200);
  assert.equal(harness.repository.order.shipmentState, 'in_transit');
  assert.equal(harness.repository.order.shipmentHistory.length, 0);
  assert.equal(harness.notifications.length, 0);
});

test('ON_VAN followed by AT_HUB records a failed delivery attempt exactly once', async () => {
  const harness = createHarness({ state: 'out_for_delivery' });
  const result = await harness.send(baseEvent({ status: 'AT_HUB' }));
  assert.equal(result.status, 200);
  assert.equal(harness.repository.order.shipmentState, 'in_transit');
  assert.equal(harness.repository.order.failedDeliveryAttempts, 1);
  assert.equal(harness.repository.order.shipmentHistory.length, 1);
  assert.equal(harness.notifications.length, 1);
});

test('two identical simultaneous events apply history and notification once', async () => {
  const harness = createHarness();
  const results = await Promise.all([harness.send(baseEvent()), harness.send(baseEvent())]);
  assert.equal(results.filter(result => result.status === 200).length, 1);
  assert.equal(results.filter(result => result.status === 503).length, 1);
  assert.equal(harness.repository.order.shipmentHistory.length, 1);
  assert.equal(harness.notifications.length, 1);
  assert.equal((await harness.send(baseEvent())).status, 200);
  assert.equal(harness.repository.order.shipmentHistory.length, 1);
  assert.equal(harness.notifications.length, 1);
});

test('releases a failed claim so a retry can apply exactly once', async () => {
  const harness = createHarness({ failApply: 1 });
  assert.equal((await harness.send(baseEvent())).status, 503);
  assert.equal(harness.repository.order.shipmentHistory.length, 0);
  assert.equal(harness.notifications.length, 0);
  assert.equal((await harness.send(baseEvent())).status, 200);
  assert.equal(harness.repository.order.shipmentHistory.length, 1);
  assert.equal(harness.notifications.length, 1);
});

test('wrong secret and missing event id do not change history or notifications', async () => {
  const harness = createHarness();
  assert.equal((await harness.send(baseEvent(), 'wrong-secret')).status, 401);
  assert.equal((await harness.send({ ...baseEvent(), event_id: '' })).status, 400);
  assert.equal(harness.repository.order.shipmentHistory.length, 0);
  assert.equal(harness.notifications.length, 0);
});

test('unknown status and tracking number do not change history or notifications', async () => {
  const harness = createHarness();
  assert.equal((await harness.send(baseEvent({ status: 'LOST' }))).status, 400);
  assert.equal((await harness.send(baseEvent({ event_id: 'unknown-tracking', tracking: 'TRK-MISSING' }))).status, 404);
  assert.equal(harness.repository.order.shipmentHistory.length, 0);
  assert.equal(harness.notifications.length, 0);
});

test('storage failure is retryable and does not change history or notifications', async () => {
  const harness = createHarness({ failClaim: 1 });
  assert.equal((await harness.send(baseEvent())).status, 503);
  assert.equal(harness.repository.order.shipmentHistory.length, 0);
  assert.equal(harness.notifications.length, 0);
});

test('deliver retries a 503 then succeeds with seeded full-jitter backoff and one log per attempt', async () => {
  const harness = createHarness();
  const logs = [];
  const delays = [];
  let calls = 0;
  const result = await deliver('http://carrier.test/webhook', baseEvent(), {
    fetchImpl: async () => {
      calls += 1;
      return calls === 1
        ? new Response('busy', { status: 503 })
        : new Response('{"success":true}', { status: 200, headers: { 'content-type': 'application/json' } });
    },
    maxAttempts: 3, baseDelayMs: 100, maxDelayMs: 250,
    random: createSeededRandom(42), sleep: async delay => delays.push(delay),
    logger: line => logs.push(line)
  });
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 2);
  assert.equal(calls, 2);
  assert.equal(logs.length, 2);
  assert.equal(delays.length, 1);
  assert.ok(delays[0] >= 0 && delays[0] <= 100);
  assert.equal(harness.repository.order.shipmentHistory.length, 0);
  assert.equal(harness.notifications.length, 0);
});

test('deliver does not retry non-retryable 4xx responses', async () => {
  const harness = createHarness();
  let calls = 0;
  const result = await deliver('http://carrier.test/webhook', baseEvent(), {
    fetchImpl: async () => { calls += 1; return new Response('bad request', { status: 400 }); },
    maxAttempts: 4, logger: () => {}, sleep: async () => {}
  });
  assert.equal(result.status, 400);
  assert.equal(result.attempts, 1);
  assert.equal(calls, 1);
  assert.equal(harness.repository.order.shipmentHistory.length, 0);
  assert.equal(harness.notifications.length, 0);
});

test('deliver retries 408 and 429 responses', async () => {
  const harness = createHarness();
  for (const status of [408, 429]) {
    let calls = 0;
    const result = await deliver('http://carrier.test/webhook', baseEvent(), {
      secret: 'sender-secret',
      fetchImpl: async (_url, options) => {
        calls += 1;
        assert.equal(options.headers['x-carrier-secret'], 'sender-secret');
        return calls === 1
          ? new Response('retry', { status })
          : new Response('ok', { status: 200 });
      },
      maxAttempts: 2, random: () => 0.5, sleep: async () => {}, logger: () => {}
    });
    assert.equal(result.ok, true);
    assert.equal(calls, 2);
  }
  assert.equal(harness.repository.order.shipmentHistory.length, 0);
  assert.equal(harness.notifications.length, 0);
});

test('deliver times out, caps jitter, logs each attempt, and stops at maxAttempts', async () => {
  const harness = createHarness();
  const delays = [];
  const logs = [];
  let calls = 0;
  const result = await deliver('http://carrier.test/webhook', baseEvent(), {
    timeoutMs: 75, maxAttempts: 2, baseDelayMs: 200, maxDelayMs: 150,
    random: () => 0.999, sleep: async delay => delays.push(delay),
    logger: line => logs.push(line),
    fetchImpl: async (_url, options) => {
      calls += 1;
      assert.ok(options.signal instanceof AbortSignal);
      throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    }
  });
  assert.equal(result.ok, false);
  assert.equal(result.attempts, 2);
  assert.equal(calls, 2);
  assert.equal(logs.length, 2);
  assert.deepEqual(delays, [149]);
  assert.equal(harness.repository.order.shipmentHistory.length, 0);
  assert.equal(harness.notifications.length, 0);
});
