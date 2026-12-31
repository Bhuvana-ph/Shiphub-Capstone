export function createSeededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const defaultSleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

export async function deliver(url, event, options = {}) {
  const {
    timeoutMs = 2500,
    maxAttempts = 4,
    baseDelayMs = 200,
    maxDelayMs = 3000,
    random = Math.random,
    sleep = defaultSleep,
    fetchImpl = globalThis.fetch,
    secret = process.env.MOCK_EXPRESS_WEBHOOK_SECRET,
    logger = line => console.log(line)
  } = options;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new TypeError('maxAttempts must be a positive integer');
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1) throw new TypeError('timeoutMs must be positive');
  if (!Number.isFinite(baseDelayMs) || baseDelayMs < 0) throw new TypeError('baseDelayMs must be non-negative');
  if (!Number.isFinite(maxDelayMs) || maxDelayMs < 0) throw new TypeError('maxDelayMs must be non-negative');

  const jitter = delayCap => {
    const sample = Number(random());
    const boundedSample = Number.isFinite(sample) ? Math.min(1, Math.max(0, sample)) : 0;
    return Math.floor(boundedSample * delayCap);
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let response;
    let retryable = false;
    let errorName;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(secret ? { 'x-carrier-secret': secret } : {})
        },
        body: JSON.stringify(event),
        signal: AbortSignal.timeout(timeoutMs)
      });
      retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      const body = await response.text();
      if (response.ok || !retryable || attempt === maxAttempts) {
        logger(JSON.stringify({ attempt, status: response.status, retryable: retryable && attempt < maxAttempts, delayMs: 0 }));
        return { ok: response.ok, status: response.status, attempts: attempt, body };
      }
      const delayCap = Math.min(maxDelayMs, baseDelayMs * (2 ** (attempt - 1)));
      const delayMs = jitter(delayCap);
      logger(JSON.stringify({ attempt, status: response.status, retryable: true, delayMs }));
      await sleep(delayMs);
    } catch (error) {
      errorName = error?.name || 'Error';
      retryable = true;
      if (attempt === maxAttempts) {
        logger(JSON.stringify({ attempt, status: null, error: errorName, retryable: false, delayMs: 0 }));
        return { ok: false, status: null, attempts: attempt, error: errorName };
      }
      const delayCap = Math.min(maxDelayMs, baseDelayMs * (2 ** (attempt - 1)));
      const delayMs = jitter(delayCap);
      logger(JSON.stringify({ attempt, status: null, error: errorName, retryable, delayMs }));
      await sleep(delayMs);
    }
  }
  throw new Error('unreachable delivery state');
}
