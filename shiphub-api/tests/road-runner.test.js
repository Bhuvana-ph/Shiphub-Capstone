import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptRoadRunnerResponse, requestRoadRunnerRates } from '../roadRunnerAdapter.js';

const shipment = { pickup: '560001', drop: '682001', grams: 1500 };
const jsonResponse = (payload, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: new Headers({ 'content-type': 'application/json' }),
  json: async () => payload
});

test('adapts valid SAVER and RUSH options to exact paise and delivery bounds', async () => {
  process.env.ROAD_RUNNER_API_URL = 'http://road-runner.test';
  process.env.ROAD_RUNNER_API_TOKEN = 'test-token';
  let request;
  const rates = await requestRoadRunnerRates(shipment, async (url, options) => {
    request = { url, options };
    return jsonResponse({ ok: true, options: [
      { tier: 'SAVER', price_inr: 89.5, days: '6-8' },
      { tier: 'RUSH', price_inr: 210, days: '1-2' }
    ] });
  });
  assert.equal(request.url, 'http://road-runner.test/road-runner/v1/estimate');
  assert.equal(request.options.headers['X-Token'], 'test-token');
  assert.deepEqual(JSON.parse(request.options.body), shipment);
  assert.deepEqual(rates.map(rate => [rate.pricePaise, rate.minDays, rate.maxDays]), [[8950, 6, 8], [21000, 1, 2]]);
});

test('maps a wrong API key to CARRIER_REQUEST_FAILED', async () => {
  await assert.rejects(
    requestRoadRunnerRates(shipment, async () => jsonResponse({ ok: false }, 401)),
    { name: 'CarrierError', reason: 'CARRIER_REQUEST_FAILED' }
  );
});

test('rejects a malformed price instead of rounding it', () => {
  assert.throws(
    () => adaptRoadRunnerResponse({ ok: true, options: [{ tier: 'SAVER', price_inr: '89.50', days: '6-8' }] }),
    { code: 'CARRIER_INVALID_RESPONSE' }
  );
});

test('maps a slow response to CARRIER_TIMEOUT', async () => {
  await assert.rejects(
    requestRoadRunnerRates(shipment, async () => {
      throw Object.assign(new Error('deadline'), { name: 'TimeoutError' });
    }),
    { code: 'CARRIER_TIMEOUT' }
  );
});

test('maps a connection failure to CARRIER_UNAVAILABLE', async () => {
  await assert.rejects(
    requestRoadRunnerRates(shipment, async () => { throw new Error('connection refused'); }),
    { code: 'CARRIER_UNAVAILABLE' }
  );
});

test('rejects an HTML response', async () => {
  await assert.rejects(
    requestRoadRunnerRates(shipment, async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'text/html' }),
      json: async () => ({})
    })),
    { code: 'CARRIER_INVALID_RESPONSE' }
  );
});

test('rejects invalid pincode or grams before sending a request', async () => {
  let called = false;
  await assert.rejects(requestRoadRunnerRates({ ...shipment, grams: 0 }, async () => {
    called = true;
  }), { code: 'CARRIER_REQUEST_FAILED' });
  assert.equal(called, false);
});

test('rejects missing fields and invalid delivery day ranges', () => {
  assert.throws(() => adaptRoadRunnerResponse({ ok: true }), { code: 'CARRIER_INVALID_RESPONSE' });
  assert.throws(() => adaptRoadRunnerResponse({
    ok: true,
    options: [{ tier: 'SAVER', price_inr: 50, days: '8-6' }]
  }), { code: 'CARRIER_INVALID_RESPONSE' });
});
