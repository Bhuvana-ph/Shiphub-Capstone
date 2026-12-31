# GraphQL assignment evidence

## Predicted response structure

Before execution, I expected `first` and `second` to be separate Seller objects. Each would include name, city, and a shippedOrders list containing only that seller’s shipped orders. The default request would return up to five orders; the variable request with `$limit: 1` would return at most one per seller. Because `listOrders` sorts newest first and seed orders are inserted in order, the expected first IDs were `DAY10-ORD-102` and `DAY10-ORD-105`.

## Queries

```graphql
fragment SellerCard on Seller {
  name
  city
  shippedOrders { id product }
}
query Sellers {
  first: seller(id: "seller-101") { ...SellerCard }
  second: seller(id: "seller-102") { ...SellerCard }
}
```

```graphql
fragment SellerCard on Seller {
  name
  city
  shippedOrders(limit: $limit) { id product }
}
query Sellers($limit: Int!) {
  first: seller(id: "seller-101") { ...SellerCard }
  second: seller(id: "seller-102") { ...SellerCard }
}
```

## Actual results

`npm run up` and `npm run gql` both completed successfully. The host already had another ShipHub stack binding ports 27017 and 3000, so this run used a temporary Compose project name (`shiphub-check`) and host ports 27018 and 3003; the other stack was left untouched. `npm run gql` seeded the two assignment sellers and their five orders, then issued the queries below.

Default-limit query, HTTP 200:

```json
{
  "data": {
    "first": {
      "name": "ABC Store",
      "city": "Bengaluru",
      "shippedOrders": [
        { "id": "DAY10-ORD-102", "product": "Keyboard" },
        { "id": "DAY10-ORD-101", "product": "Laptop" }
      ]
    },
    "second": {
      "name": "XYZ Store",
      "city": "Mumbai",
      "shippedOrders": [
        { "id": "DAY10-ORD-105", "product": "Tablet" },
        { "id": "DAY10-ORD-104", "product": "Phone" }
      ]
    }
  }
}
```

Variable query (`$limit: 1`), HTTP 200:

```json
{
  "data": {
    "first": {
      "name": "ABC Store",
      "city": "Bengaluru",
      "shippedOrders": [{ "id": "DAY10-ORD-102", "product": "Keyboard" }]
    },
    "second": {
      "name": "XYZ Store",
      "city": "Mumbai",
      "shippedOrders": [{ "id": "DAY10-ORD-105", "product": "Tablet" }]
    }
  }
}
```

The predicted structure matched the actual structure and seller isolation; the order IDs also matched the newest-first prediction.

## Invalid request results

| Request | HTTP status | Error message | Resolver reached? | Database reached? |
|---|---:|---|---|---|
| `{ seller(id: "seller-101") { missingField } }` | 200 | `Cannot query field "missingField" on type "Seller".` | No; schema validation rejects it | No |
| `shippedOrders(limit: 500)` | 200 | `Limit must be between 1 and 100` | Yes; the Seller field resolver calls `checkLimit` | No; validation throws before `listOrders` |
| `mutation { __typename }` sent using GET | 200 | `The mutation operation is not supported by the schema.` | No; schema has no Mutation type | No |

The GET request reaches schema validation because this GraphQL API defines no Mutation type; no mutation resolver or database operation exists in this API.
