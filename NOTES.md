
## Day 14: Mock Express webhook hardening

Submission type: Individual.

Tests were added first and initially failed because the receiver and sender modules were not present. The finished check suite now covers claim deduplication, replay ordering, concurrent delivery, retry after processing failure, auth/validation, storage failure, sender retry classes, timeout caps, seeded jitter, plus the Day 13 flow.

Deliberately removed guard (saw → cause → fix → test): saw `same event received twice changes history and notifications once` fail with the notification assertion `2 !== 1` after I temporarily removed the receiver's `!claim.claimed` short circuit → the replay reached notification handling a second time instead of being acknowledged from the unique claim → restored the insert-first duplicate branch and the unique `(carrier, eventId)` index → the test passed again, and `npm run check` passed the full focused suite.

Seeded `deliver()` proof (seed 42):

```text
{"attempt":1,"status":503,"retryable":true,"delayMs":120}
{"attempt":2,"status":200,"retryable":false,"delayMs":0}
result={"ok":true,"status":200,"attempts":2,"body":"{\"success\":true}"}
```

Reflection (Day 14): I chose an insert-first carrier/event claim with a unique compound key because the carrier can retry or deliver the same event concurrently, and a process-local cache cannot coordinate multiple API instances. The shipment state, event timestamp, and history record are applied with one conditional MongoDB document update; notifications are written afterward with their own unique event key, so a retry cannot add a second history or notification. The timestamp comparison happens before the transition and again in the atomic update, preventing a delayed event from rolling the shipment backward even when two different events race. A repeated event that is already applied receives HTTP 200 so Mock Express stops retrying it, while an event still being processed receives 503 so the sender retries after the claim resolves. A remaining failure is a hard process crash after the claim insert but before processing: the claim can remain `processing`, so retries receive 503 without automatic recovery. A production deployment should add expiring claim leases and a recovery worker, while preserving the unique event key and history guard.

## Seller API security audit and repair

| Affected route or code | Flaw and attack | Missing check / repair |
|---|---|---|
| `GET /orders` | Unauthenticated requests could enumerate every seller's orders. | Authentication plus seller-scoped queries; only admins receive the unscoped list. |
| `GET /orders/:id` | An attacker could read another seller's order by guessing or obtaining its ID (IDOR). | Bearer JWT verification and `ownedOrder`; unowned orders return 404. |
| `POST /orders` | Requests had no identity; an order had no trusted owner, and a body-provided owner could not be trusted. | Set `sellerId` from `req.auth` created from the verified token. |
| `PATCH /orders/:id` | Any caller could change another seller's customer, product, or status. | Reusable authentication and ownership middleware before the update. |
| `PATCH /shipments/:id/state` | Unauthenticated callers could alter shipment state. | Authentication plus `ownedOrder` before applying `move()`. |
| `GET /rates` | Anonymous callers could trigger carrier quote traffic and consume a configured carrier service. | Require a valid seller/admin bearer token. |
| Login/JWT handling | No password credential flow or JWT verification existed, so no cryptographic identity boundary protected the API. | Scrypt password hashes, constant-time password comparison, HS256-only JWT verification with issuer/audience/expiry checks, and a configured 32-byte secret. |
| Order deletion | There was no authorization policy for destructive deletes. | Added `DELETE /orders/:id` with admin-only role middleware; sellers receive 403. |

Findings in saw → cause → fix → test format:

- **GET order IDOR:** saw an order could be fetched without authentication and without checking its `sellerId` → the route treated an order ID as authorization → added JWT middleware and `ownedOrder`, returning 404 for another seller → `GET /orders/:id returns 404 for another seller's order` passes; missing and expired credentials return 401.
- **Untrusted order ownership:** saw a caller could create orders without an authenticated seller identity → order ownership was not derived from a trusted principal → set `sellerId` only from the authenticated token and scope idempotency replay to the same seller → `POST /orders takes sellerId from the authenticated token, not the body` passes even when the body names another seller.
- **JWT algorithm confusion:** saw unsigned or edited tokens were not checked by an authentication layer → no fixed algorithm, issuer, audience, signature, or expiration validation existed → verify only HS256 tokens and reject placeholder secrets → `rejects edited and alg:none tokens with 401` and `rejects the documented JWT secret placeholder at startup` pass.

Seller accounts can be provisioned by setting `SEED_SELLER_101_EMAIL` and `SEED_SELLER_101_PASSWORD` (and the corresponding 102 values) in the ignored local `.env` before running `seed-seller.js`; passwords are stored only as scrypt hashes. No default credentials are provided. Admin role assignment must be performed by a trusted database operator, never by a request field.
