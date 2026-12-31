import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import Seller from '../seller-model.js';
import Order from '../order-model.js';
import { assertJwtConfiguration, signSellerToken } from '../auth.js';
import { hashPassword } from '../passwords.js';

process.env.JWT_SECRET = Buffer.from(Array.from({ length: 32 }, (_value, index) => index + 1)).toString('hex');
const { app } = await import('../server.js');

const sellers = [
  { id: 'seller-101', name: 'ABC Store', email: 'abc@example.test', role: 'seller', isActive: true },
  { id: 'seller-102', name: 'XYZ Store', email: 'xyz@example.test', role: 'seller', isActive: true },
  { id: 'admin-1', name: 'Admin', email: 'admin@example.test', role: 'admin', isActive: true }
];
let orders;
let server;
let baseURL;
let originalSellerFindOne;
let originalOrderFindOne;
let originalOrderCreate;
let originalOrderFindOneAndDelete;
let ownerToken;
let otherSellerToken;
let adminToken;

function query(value) {
  const result = Promise.resolve(value);
  result.select = () => result;
  return result;
}

before(async () => {
  sellers[0].passwordHash = await hashPassword('correct horse battery staple');
  sellers[1].passwordHash = await hashPassword('another secure password');
  sellers[2].passwordHash = await hashPassword('admin secure password phrase');
  orders = [{ id: 'ORD-OWNER', customer: 'Test buyer', product: 'Keyboard', sellerId: 'seller-101', status: 'Pending' }];

  originalSellerFindOne = Seller.findOne;
  originalOrderFindOne = Order.findOne;
  originalOrderCreate = Order.create;
  originalOrderFindOneAndDelete = Order.findOneAndDelete;
  Seller.findOne = filter => query(sellers.find(seller =>
    (filter.id && seller.id === filter.id) || (filter.email && seller.email === filter.email)
  ) || null);
  Order.findOne = filter => query(orders.find(order => order.id === filter.id) || null);
  Order.create = async values => {
    const created = { ...values, id: `SECURITY-ORDER-${orders.length + 1}` };
    orders.push(created);
    return { toJSON: () => ({ ...created }) };
  };
  Order.findOneAndDelete = filter => {
    const index = orders.findIndex(order => order.id === filter.id);
    return query(index < 0 ? null : orders.splice(index, 1)[0]);
  };

  ownerToken = signSellerToken(sellers[0]);
  otherSellerToken = signSellerToken(sellers[1]);
  adminToken = signSellerToken(sellers[2]);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  baseURL = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  Seller.findOne = originalSellerFindOne;
  Order.findOne = originalOrderFindOne;
  Order.create = originalOrderCreate;
  Order.findOneAndDelete = originalOrderFindOneAndDelete;
});

const getOrder = (token, id = 'ORD-OWNER') => fetch(`${baseURL}/orders/${id}`, {
  headers: token ? { Authorization: `Bearer ${token}` } : {}
});

test('GET /orders/:id returns 401 without a token', async () => {
  const response = await getOrder(null);
  assert.equal(response.status, 401);
});

test('GET /orders/:id returns 401 for an expired token', async () => {
  const expired = jwt.sign({ role: 'seller' }, process.env.JWT_SECRET, {
    algorithm: 'HS256', subject: 'seller-101', issuer: 'shiphub-api', audience: 'shiphub-api', expiresIn: -1
  });
  const response = await getOrder(expired);
  assert.equal(response.status, 401);
});

test("GET /orders/:id returns 404 for another seller's order", async () => {
  const response = await getOrder(otherSellerToken);
  assert.equal(response.status, 404);
});

test("GET /orders/:id returns the owner's order", async () => {
  const response = await getOrder(ownerToken);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).sellerId, 'seller-101');
});

test('POST /orders takes sellerId from the authenticated token, not the body', async () => {
  const response = await fetch(`${baseURL}/orders`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ customer: 'Buyer', product: 'Mouse', sellerId: 'seller-102' })
  });
  assert.equal(response.status, 201);
  const created = await response.json();
  assert.equal(created.sellerId, 'seller-101');
  assert.equal(orders.find(order => order.id === created.id).sellerId, 'seller-101');
});

test('rejects edited and alg:none tokens with 401', async () => {
  const [header, payload, signature] = ownerToken.split('.');
  const alteredSignature = `${signature[0] === 'a' ? 'b' : 'a'}${signature.slice(1)}`;
  const edited = `${header}.${payload}.${alteredSignature}`;
  const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const nonePayload = Buffer.from(JSON.stringify({ sub: 'seller-101', role: 'seller', iss: 'shiphub-api', aud: 'shiphub-api', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  assert.equal((await getOrder(edited)).status, 401);
  assert.equal((await getOrder(`${noneHeader}.${nonePayload}.`)).status, 401);
});

test('rejects the documented JWT secret placeholder at startup', () => {
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'replace-with-at-least-32-random-bytes-for-jwt-signing';
  assert.throws(assertJwtConfiguration, /configured random value/);
  process.env.JWT_SECRET = previous;
});

test('rejects a low-entropy JWT secret even when it meets the length minimum', () => {
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'a'.repeat(64);
  assert.throws(assertJwtConfiguration, /random value/);
  process.env.JWT_SECRET = previous;
});

test('seller receives 403 for delete and admin can delete', async () => {
  const forbidden = await fetch(`${baseURL}/orders/ORD-OWNER`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${ownerToken}` }
  });
  assert.equal(forbidden.status, 403);
  const removed = await fetch(`${baseURL}/orders/ORD-OWNER`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(removed.status, 200);
});

test('login returns a signed token for valid credentials and 401 for invalid credentials', async () => {
  const valid = await fetch(`${baseURL}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'ABC@example.test', password: 'correct horse battery staple' })
  });
  assert.equal(valid.status, 200);
  const validBody = await valid.json();
  assert.equal(validBody.seller.id, 'seller-101');
  assert.equal(jwt.verify(validBody.token, process.env.JWT_SECRET, { algorithms: ['HS256'], issuer: 'shiphub-api', audience: 'shiphub-api' }).sub, 'seller-101');

  const invalid = await fetch(`${baseURL}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'abc@example.test', password: 'wrong password phrase' })
  });
  assert.equal(invalid.status, 401);
});

test('POST /orders rejects customer and product text over the maximum length', async () => {
  const beforeCount = orders.length;
  const responses = await Promise.all([
    fetch(`${baseURL}/orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ customer: 'C'.repeat(201), product: 'Mouse' })
    }),
    fetch(`${baseURL}/orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ customer: 'Buyer', product: 'P'.repeat(201) })
    })
  ]);
  assert.deepEqual(responses.map(response => response.status), [400, 400]);
  assert.equal(orders.length, beforeCount);
});
