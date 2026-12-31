const endpoint = process.env.GRAPHQL_URL ?? 'http://localhost:3000/graphql';

const query = `
  fragment SellerCard on Seller {
    name
    city
    shippedOrders { id product }
  }
  query Sellers {
    first: seller(id: "seller-101") { ...SellerCard }
    second: seller(id: "seller-102") { ...SellerCard }
  }
`;

const variableQuery = `
  fragment SellerCard on Seller {
    name
    city
    shippedOrders(limit: $limit) { id product }
  }
  query Sellers($limit: Int!) {
    first: seller(id: "seller-101") { ...SellerCard }
    second: seller(id: "seller-102") { ...SellerCard }
  }
`;

async function send(label, gql, variables) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: gql, ...(variables ? { variables } : {}) })
  });
  const body = await response.json();
  console.log(`\n### ${label} (HTTP ${response.status})`);
  console.log(JSON.stringify(body, null, 2));
}

await send('Two sellers, aliases, and fragment', query);
await send('Two sellers with a limit variable', variableQuery, { limit: 1 });
await send('Unknown field', '{ seller(id: "seller-101") { missingField } }');
await send('Invalid limit', '{ seller(id: "seller-101") { shippedOrders(limit: 500) { id } } }');

const mutationResponse = await fetch(
  `${endpoint}?query=${encodeURIComponent('mutation { __typename }')}`
);
console.log(`\n### Mutation over GET (HTTP ${mutationResponse.status})`);
console.log(await mutationResponse.text());
