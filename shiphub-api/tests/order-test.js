import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Seller from '../seller-model.js';
import Order from '../order-model.js';
import { signSellerToken } from '../auth.js';

process.env.JWT_SECRET ||= Buffer.from(Array.from({ length: 32 }, (_value, index) => index + 33)).toString('hex');
const { app } = await import('../server.js');

let server;
let baseURL;
let accessToken;

before(async () => {
  if (!process.env.MONGODB_URI?.includes('/shiphub_test')) {
    throw new Error('Tests must run against shiphub_test');
  }

  await mongoose.connect(process.env.MONGODB_URI);

  assert.equal(mongoose.connection.name, 'shiphub_test');

  await Seller.updateOne({ id: 'integration-seller' }, {
    $set: {
      id: 'integration-seller', name: 'Integration Seller', city: 'Test City',
      role: 'seller', isActive: true
    }
  }, { upsert: true });
  accessToken = signSellerToken({ id: 'integration-seller', role: 'seller' });

  server = app.listen(0);

  await new Promise(resolve => server.once('listening', resolve));

  baseURL = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await Order.deleteMany({
    idempotencyKey: 'automated-test-key'
  });
  await Seller.deleteOne({ id: 'integration-seller' });

  if (server) {
    await new Promise(resolve => server.close(resolve));
  }

  await mongoose.disconnect();
});

test('rejects an invalid priority for an authenticated seller', async () => {
  const response = await fetch(`${baseURL}/orders?priority=urgent`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });

  assert.equal(response.status, 400);

  const body = await response.json();

  assert.match(body.error, /Invalid priority/);
});

test('creates an order and verifies it exists in the database', async () => {
  const response = await fetch(`${baseURL}/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': 'automated-test-key',
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({
      customer: 'Test Customer',
      product: 'Test Product',
      sellerId: 'attacker-selected-seller'
    })
  });

  assert.equal(response.status, 201);

  const createdOrder = await response.json();

  const savedOrder = await Order.collection.findOne({
    id: createdOrder.id
  });

  assert.ok(savedOrder);
  assert.equal(savedOrder.customer, 'Test Customer');
  assert.equal(savedOrder.product, 'Test Product');
  assert.equal(savedOrder.sellerId, 'integration-seller');
});
