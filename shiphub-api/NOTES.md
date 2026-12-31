# Assignment: Repair, Prove and Document the ShipHub Stack

## Fault 1: MongoDB image incompatible with the host kernel

Symptom: MongoDB container exited during startup.
Evidence:`docker compose ps -a` showed `Exited (1)`. Timestamped logs reported a known incompatibility with Linux kernel 6.19 and newer. Host kernel: `7.0.0-43-generic`.
Cause: The original `mongo:8.0` image could not start correctly on this host.
Fix:Changed the image to `mongo:7.0`.
Proof: MongoDB started and passed its health check.

## Fault 2: Incorrect MongoDB connection address

Symptom:The API could not connect to MongoDB when running inside Docker.
Evidence:The original `.env` used `mongodb://127.0.0.1:27017/shiphub`.
Cause:Inside the API container, `127.0.0.1` refers to the API container itself, not the MongoDB container.
Fix:Changed the URI to `mongodb://mongo:27017/shiphub`, using the Compose service name.
Proof: API logs showed `MongoDB connected successfully`, and the API became healthy.

## Fault 3: Missing MongoDB configuration in the example environment file

Symptom: The example environment file did not provide the MongoDB connection setting.
Evidence: The original `shiphub-api/.env.example` contained only `PORT` and `LOG_LEVEL`.
Cause: The required `MONGODB_URI` setting was missing.
Fix: Added `MONGODB_URI=mongodb://mongo:27017/shiphub`.
Proof: The API and migration service started successfully using the Compose environment configuration.

## Fault 4: Missing service health checks and startup dependencies

Symptom: The original Compose configuration did not verify database readiness before starting dependent services.
Evidence: The original configuration had no MongoDB health check or API health check.
Cause: Container startup alone does not guarantee that the database is ready to accept connections.
Fix: Added MongoDB and API health checks, `service_healthy` for MongoDB dependencies, and `service_completed_successfully` for the migration dependency.
Proof: `docker compose up -d --build --wait` completed with MongoDB and API healthy and migration exited with code 0.

## Fault 5: Migration was not a separate Compose service

Symptom: The original Compose configuration did not run the priority migration as part of stack startup.
Evidence: There was no migration service in the original Compose configuration.
Cause: Database migration execution was not included in the startup sequence.
Fix: Added a separate `migrate` service that runs `migrations/add-priority.js` after MongoDB becomes healthy.
Proof: `docker compose ps -a` showed `shiphub-migrate-1` as `Exited (0)`.

## Fault 6: Missing convenience scripts

Symptom: The root package did not provide the required `npm run up` and `npm run down` commands.
Evidence: The original root package scripts did not contain these commands.
Cause: Compose startup and shutdown commands were not defined as npm scripts.
Fix: Added `up` and `down` scripts to the root `package.json`.
Proof: Both `npm run up` and `npm run down` executed successfully.

## Verification Evidence

`docker compose config --quiet` completed without errors.
Three clean startup runs completed successfully using `npm run up`.
Each successful run showed MongoDB healthy, API healthy, and migration exited with code 0.
Created order: `ORD-1795606933582`.
Ran `npm run down` followed by `npm run up`.
Retrieved the same order successfully using `GET /orders/ORD-1795606933582`.
This proved that the MongoDB volume preserved order data across a normal Compose shutdown and restart.

### Why use service_healthy instead of short dependency syntax?

Short dependency syntax waits for a container to start, not for its service to become ready. `service_healthy` waits until the health check succeeds. This prevents the API and migration from trying to connect to MongoDB before it is ready.

### Why keep migration as a separate service?

Migration is a one-time database task, not a long-running API process. Keeping it separate makes its success or failure visible and allows the API to start only after migration completes successfully.

### One remaining weakness

The stack does not currently define resource limits for its containers. A service could consume too much CPU or memory and affect the other services on the same host.

## GraphQL assignment decision note
For the support screen, GraphQL is a good fit because it can return seller name, city, and a small list of shipped order IDs and products in one request. The equivalent REST screen would need a seller request plus an order request for each seller, or a broader orders response that includes fields the screen does not use. GraphQL lets the screen request only the fields it displays, which reduces response size when the underlying records have additional fields. The tradeoff is the extra schema and resolver layer that the team must maintain. The shipped-order resolver calls the store function so filtering and query details stay in the data-access layer instead of coupling the API field to MongoDB.

## Day 13: Return to Sender

The shipment graph is `created → label_created → picked_up → in_transit → out_for_delivery`. From `out_for_delivery`, delivery can succeed (`delivered`), delivery can be retried (`in_transit`), or after three failed attempts the parcel can return (`returned`). Both `delivered` and `returned` are final states.

```mermaid
stateDiagram-v2
  [*] --> created
  created --> label_created
  label_created --> picked_up
  picked_up --> in_transit
  in_transit --> out_for_delivery
  out_for_delivery --> delivered: delivery succeeds
  out_for_delivery --> in_transit: retry delivery
  out_for_delivery --> returned: three failed attempts
  delivered --> [*]
  returned --> [*]
```

Returned parcels keep order status `Shipped`; the shipment state carries the physical return outcome while the order remains part of the shipped lifecycle. Sellers see that the package is being returned, while customers can distinguish it from a successful delivery using the shipment state. A separate `Returned` order status would conflate fulfillment outcome with the current order lifecycle and would require extra status handling throughout the UI and API.

API evidence (the order is currently `out_for_delivery` with two recorded failed attempts; this request records the third):

```http
PATCH /shipments/ORD-123/state
Content-Type: application/json

{"next":"returned"}
```

```http
HTTP/1.1 200 OK
{"success":true,"next":"returned","data":{"id":"ORD-123","status":"Shipped","shipmentState":"returned","failedDeliveryAttempts":3}}
```

Attempting to transition the now-returned shipment:

```http
PATCH /shipments/ORD-123/state
Content-Type: application/json

{"next":"in_transit"}
```

```http
HTTP/1.1 409 Conflict
{"success":false,"error":"Cannot transition shipment from returned to in_transit"}
```

Tests cover `allows out_for_delivery to returned after failed delivery attempts` (with two earlier failures), `refuses return before the third failed delivery attempt`, `refuses picked_up directly to returned`, `returned is terminal and no move out is accepted`, `every shipment state is reachable from created`, `shipment transitions map to valid order states and legal order transitions`, and `terminal guard catches a missing returned transition restriction`.

Reflection: I chose to make `returned` a terminal shipment state because this flow has no modeled second delivery attempt after the parcel reaches the seller. I kept the order as `Shipped` so the order state does not claim successful delivery or introduce a new customer-facing lifecycle state. The seller and customer can use `shipmentState: returned` to understand the physical outcome while order reporting remains compatible.

Deliberate bug note (saw → cause → fix → test): saw a possible `returned → in_transit` path during the first transition review → it would let a terminal return silently re-enter delivery → kept `returned` with an empty transition list and made `move()` reject every outgoing transition → `terminal guard catches a missing returned transition restriction`.
