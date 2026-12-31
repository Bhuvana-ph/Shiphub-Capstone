export class CarrierError extends Error {
  constructor(reason, message) {
    super(message);
    this.name = 'CarrierError';
    this.reason = reason;
    this.code = reason;
  }
}

const carrierError = (reason, message) => new CarrierError(reason, message);

function toPaise(priceInRupees) {
  if (
    typeof priceInRupees !== 'number' ||
    !Number.isFinite(priceInRupees) ||
    priceInRupees < 0 ||
    !/^\d+(?:\.\d{1,2})?$/.test(String(priceInRupees))
  ) {
    throw carrierError('CARRIER_INVALID_RESPONSE', 'Road Runner returned an invalid price');
  }

  const [rupees, paise = ''] = String(priceInRupees).split('.');
  const amount = Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
  if (!Number.isSafeInteger(amount)) {
    throw carrierError('CARRIER_INVALID_RESPONSE', 'Road Runner returned an invalid price');
  }
  return amount;
}

function parseDays(value) {
  const match = typeof value === 'string' && /^(\d+)-(\d+)$/.exec(value);
  if (!match) {
    throw carrierError('CARRIER_INVALID_RESPONSE', 'Road Runner returned invalid delivery days');
  }

  const minDays = Number(match[1]);
  const maxDays = Number(match[2]);
  if (!Number.isSafeInteger(minDays) || !Number.isSafeInteger(maxDays) || minDays < 1 || maxDays < minDays) {
    throw carrierError('CARRIER_INVALID_RESPONSE', 'Road Runner returned invalid delivery days');
  }
  return { minDays, maxDays };
}

export function adaptRoadRunnerResponse(payload) {
  if (!payload || typeof payload !== 'object' || payload.ok !== true || !Array.isArray(payload.options)) {
    throw carrierError('CARRIER_INVALID_RESPONSE', 'Road Runner returned invalid rate data');
  }

  return payload.options.map(option => {
    if (!option || typeof option.tier !== 'string' || !option.tier.trim()) {
      throw carrierError('CARRIER_INVALID_RESPONSE', 'Road Runner returned an invalid service tier');
    }
    const pricePaise = toPaise(option.price_inr);
    const { minDays, maxDays } = parseDays(option.days);
    return {
      carrierCode: 'ROAD_RUNNER',
      carrierName: 'Road Runner',
      serviceType: option.tier,
      price: pricePaise / 100,
      pricePaise,
      currency: 'INR',
      estimatedDeliveryDays: minDays,
      minDays,
      maxDays
    };
  });
}

export async function requestRoadRunnerRates({ pickup, drop, grams }, fetchImpl = globalThis.fetch) {
  if (!/^\d{6}$/.test(String(pickup ?? '')) || !/^\d{6}$/.test(String(drop ?? '')) || !Number.isSafeInteger(grams) || grams <= 0) {
    throw carrierError('CARRIER_REQUEST_FAILED', 'pickup and drop must be 6-digit pincodes and grams must be a positive integer');
  }

  const url = process.env.ROAD_RUNNER_API_URL || 'http://localhost:4001';
  const token = process.env.ROAD_RUNNER_API_TOKEN || '';
  const timeout = Number(process.env.ROAD_RUNNER_TIMEOUT_MS || 2500);
  let response;
  try {
    response = await fetchImpl(`${url.replace(/\/$/, '')}/road-runner/v1/estimate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Token': token },
      body: JSON.stringify({ pickup: String(pickup), drop: String(drop), grams }),
      signal: AbortSignal.timeout(timeout)
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw carrierError('CARRIER_TIMEOUT', 'Road Runner request timed out');
    }
    throw carrierError('CARRIER_UNAVAILABLE', 'Road Runner is unavailable');
  }

  if (response.status === 401) {
    throw carrierError('CARRIER_REQUEST_FAILED', 'Road Runner rejected its API token');
  }
  if (response.status === 429 || response.status >= 500) {
    throw carrierError('CARRIER_UNAVAILABLE', 'Road Runner is temporarily unavailable');
  }
  if (!response.ok) {
    throw carrierError('CARRIER_REQUEST_FAILED', 'Road Runner rejected the estimate request');
  }

  try {
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) throw new Error('Unexpected content type');
    return adaptRoadRunnerResponse(await response.json());
  } catch (error) {
    if (error instanceof CarrierError) throw error;
    throw carrierError('CARRIER_INVALID_RESPONSE', 'Road Runner returned an invalid response');
  }
}
