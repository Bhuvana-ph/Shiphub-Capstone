# Mock Express webhook contract

Submission type: Individual.

Endpoint: `POST /webhooks/carrier/mock-express`
Authentication: `x-carrier-secret` must equal the locally configured `MOCK_EXPRESS_WEBHOOK_SECRET`.
Required JSON fields: `event_id`, `tracking`, `status`, `occurred_at` (valid timestamp).

Status mapping: `COLLECTED → picked_up`, `AT_HUB → in_transit`, `ON_VAN → out_for_delivery`, `DROPPED_OFF → delivered`.

| Scenario | HTTP and response | Shipment state / history / notifications | Carrier retry? |
|---|---|---|---|
| Valid event | `200 {"success":true,"next":"in_transit"}` | State moves once; append one history record; create one notification record. | No |
| Repeated event already applied | `200 {"success":true,"duplicate":true}` | No additional state, history, or notification changes. | No. A successful acknowledgement stops endless redelivery. |
| Same event currently processing | `503 {"success":false,"error":"Event is already processing; retry later"}` | No additional changes. The first claimant is the only processor. | Yes |
| Older event with a new ID | `200 {"success":true,"ignored":"stale"}` | No state, history, or notification changes; claim is marked ignored. | No |
| Unknown status | `400 {"success":false,"error":"Unknown Mock Express status"}` | No state, history, or notification changes; validation happens before claiming. | No |
| Unknown tracking number | `404 {"success":false,"error":"Unknown tracking number"}` | No state, history, or notification changes; claim is marked rejected. | No |
| Wrong secret | `401 {"success":false,"error":"Invalid carrier secret"}` | No state, history, or notification changes; no claim is created. | No |
| Missing event ID | `400 {"success":false,"error":"event_id is required"}` | No state, history, or notification changes; no claim is created. | No |
| Storage/database unavailable | `503 {"success":false,"error":"Webhook storage unavailable"}` or `Webhook processing failed; retry later` | No state/history/notification change if claim or state write failed. A failed post-write notification can be recovered from the event ID in shipment history. | Yes |

Claims are inserted before processing with unique key `(carrier, event_id)`. Applied duplicates return `200` because the original event already completed; retrying it cannot make progress and should stop. Notifications are inserted after the order update and use the same carrier/event key as a unique idempotency key. The order state, event timestamp, and history entry are written together in one MongoDB document update with a compare-and-swap state and timestamp guard.

`occurred_at` must be strictly newer than the shipment's last accepted carrier event. Delivery attempts count when an `ON_VAN` shipment later maps back to `in_transit` through an `AT_HUB` event. A third failed attempt can then move to `returned` through the Day 13 state machine. Invalid state transitions return `409` and are not retried as malformed carrier data.

## Mock sender retry contract

`deliver(url, event, options)` posts JSON with the configured `x-carrier-secret` and an `AbortSignal.timeout`. Attempts are bounded by `maxAttempts`. Retried failures use full-jitter exponential backoff: `floor(random() * min(maxDelayMs, baseDelayMs * 2^(attempt - 1)))`. Network/timeouts, HTTP 5xx, 408, and 429 are retryable; other 4xx responses are returned without retry. The sender emits exactly one JSON log line per attempt and accepts an injected random source and sleep function for repeatable tests.
