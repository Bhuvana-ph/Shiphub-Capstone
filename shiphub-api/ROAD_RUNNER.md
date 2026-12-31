# Road Runner carrier integration

## Architecture and mapping

`HTTP Core (/rates) → Road Runner adapter/port → Road Runner API` (the local Compose service is the API mock). The existing project had no carrier or shipping-rate layer, so `/rates` is a small read-only quote endpoint and the adapter is the contract boundary. Road Runner differs from the existing order API in its `X-Token` authentication, `/road-runner/v1/estimate` path, pincode/grams payload, and `{ ok, options }` result with rupees and a day range.

| Failure | `CarrierError` reason | Reasoning |
|---|---|---|
| Timeout | `CARRIER_TIMEOUT` | Deadline exceeded; the carrier may recover. |
| Connection failure | `CARRIER_UNAVAILABLE` | Upstream cannot currently be reached. |
| 5xx or 429 | `CARRIER_UNAVAILABLE` | Upstream/server throttling can be transient. |
| 401 | `CARRIER_REQUEST_FAILED` | Credential is rejected; retry cannot repair configuration. |
| Other 4xx | `CARRIER_REQUEST_FAILED` | Carrier rejected the request. |
| HTML, malformed JSON, missing fields, bad price or day range | `CARRIER_INVALID_RESPONSE` | Response violates the contract and cannot be presented safely. |

`price_inr` must be a finite JSON number with at most two decimal places. Conversion splits rupees and fractional digits into integer paise; it never rounds. `days` must match `min-max` with positive integers and `max >= min`.

## Mock behavior and configuration

The mock lives in `road-runner-mock.js`; it checks the `X-Token`, six-digit pincodes, and positive integer grams. Normal responses return the assignment's SAVER and RUSH options. `ROAD_RUNNER_MOCK_MODE` supports `off`, `slow`, `server_error`, `rate_limited`, `html`, and `malformed`. The malformed fixture is `{"ok":true,"options":[{"tier":"SAVER","price_inr":"89.50","days":"6-8"}]}`: price is intentionally a string. `ROAD_RUNNER_MOCK_DELAY_MS` configures slow mode.

Set `ROAD_RUNNER_API_URL`, `ROAD_RUNNER_API_TOKEN`, `ROAD_RUNNER_TIMEOUT_MS`, `ROAD_RUNNER_MOCK_MODE`, and `ROAD_RUNNER_MOCK_DELAY_MS` in `shiphub-api/.env`; `.env.example` has placeholders. Compose loads the API token into the backend and mock over the private service network. Never commit `.env` or expose tokens in logs, error messages, screenshots, or Git. Use a unique random local key; production secrets should come from a managed secret store.

## GET `/rates` examples

Request: `GET /rates?pickup=560001&drop=682001&grams=1500`.

Normal response:

```json
{"success":true,"rates":[{"carrierCode":"ROAD_RUNNER","carrierName":"Road Runner","serviceType":"SAVER","price":89.5,"pricePaise":8950,"currency":"INR","estimatedDeliveryDays":6,"minDays":6,"maxDays":8},{"carrierCode":"ROAD_RUNNER","carrierName":"Road Runner","serviceType":"RUSH","price":210,"pricePaise":21000,"currency":"INR","estimatedDeliveryDays":1,"minDays":1,"maxDays":2}]}
```

Slow mode beyond the timeout:

```json
{"success":false,"error":{"code":"CARRIER_TIMEOUT","message":"Road Runner request timed out"}}
```

Malformed mode returns HTTP 503 with `{"success":false,"error":{"code":"CARRIER_INVALID_RESPONSE","message":"Road Runner returned an invalid price"}}`.

## Reflection

I added the Road Runner adapter, mock service, quote route, configuration, Compose service, integration tests, and this note inside the existing ShipHub API project. I left the current order model, store, order routes, and MongoDB migration untouched because carrier quotes do not need order persistence. The API route validates quote inputs, while the adapter owns carrier-specific formatting, authentication, response validation, and amount conversion. This keeps external details out of the order model and lets the same mock exercise the carrier contract locally. Existing API startup and order endpoints retain their current behavior. The mock and backend share a local token through the ignored `.env`; that is convenient for development but is not a production secret-management strategy. The `/rates` endpoint now requires a verified seller or admin token; this project still does not bind a seller token to a configured pickup pincode or carrier account.
