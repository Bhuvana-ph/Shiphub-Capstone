import test from 'node:test';
import assert from 'node:assert/strict';
import {
  InvalidTransitionError,
  move,
  ORDER_FLOW,
  ORDER_STATUS_FOR,
  SHIPMENT_FLOW
} from '../fulfilment/flows.js';

test('allows out_for_delivery to returned after failed delivery attempts', () => {
  assert.equal(
    move(SHIPMENT_FLOW, 'out_for_delivery', 'returned', 'shipment', { failedDeliveryAttempts: 2 }),
    'returned'
  );
});

test('refuses return before the third failed delivery attempt', () => {
  assert.throws(
    () => move(SHIPMENT_FLOW, 'out_for_delivery', 'returned', 'shipment', { failedDeliveryAttempts: 1 }),
    error => error instanceof InvalidTransitionError && error.message === 'Cannot transition shipment to returned before three failed delivery attempts'
  );
});

test('refuses picked_up directly to returned', () => {
  assert.throws(
    () => move(SHIPMENT_FLOW, 'picked_up', 'returned', 'shipment'),
    error => error instanceof InvalidTransitionError && error.message === 'Cannot transition shipment from picked_up to returned'
  );
});

test('returned is terminal and no move out is accepted', () => {
  assert.deepEqual(SHIPMENT_FLOW.returned, []);
  for (const state of Object.keys(SHIPMENT_FLOW)) {
    assert.throws(() => move(SHIPMENT_FLOW, 'returned', state, 'shipment'), InvalidTransitionError);
  }
});

test('every shipment state is reachable from created', () => {
  const visited = new Set(['created']);
  const queue = ['created'];
  while (queue.length) {
    for (const next of SHIPMENT_FLOW[queue.shift()]) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  assert.deepEqual([...visited].sort(), Object.keys(SHIPMENT_FLOW).sort());
});

test('shipment transitions map to valid order states and legal order transitions', () => {
  const validOrders = new Set(Object.keys(ORDER_FLOW));
  for (const [shipmentState, nextStates] of Object.entries(SHIPMENT_FLOW)) {
    const currentOrder = ORDER_STATUS_FOR[shipmentState];
    assert.ok(validOrders.has(currentOrder), `${shipmentState} maps to a known order state`);
    for (const nextShipment of nextStates) {
      const nextOrder = ORDER_STATUS_FOR[nextShipment];
      assert.ok(validOrders.has(nextOrder), `${nextShipment} maps to a known order state`);
      if (currentOrder !== nextOrder) {
        assert.ok(ORDER_FLOW[currentOrder].includes(nextOrder), `${currentOrder} can move to ${nextOrder}`);
      }
    }
  }
  assert.equal(ORDER_STATUS_FOR.returned, 'Shipped');
});

test('terminal guard catches a missing returned transition restriction', () => {
  assert.throws(() => move(SHIPMENT_FLOW, 'returned', 'in_transit', 'shipment'), InvalidTransitionError);
});
