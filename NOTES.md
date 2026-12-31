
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
