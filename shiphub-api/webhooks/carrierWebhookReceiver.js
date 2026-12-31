import { timingSafeEqual } from 'node:crypto';
import CarrierEvent from '../carrier-event-model.js';
import Order from '../order-model.js';
import ShipmentNotification from '../shipment-notification-model.js';
import {
  InvalidTransitionError,
  move,
  ORDER_FLOW,
  ORDER_STATUS_FOR,
  SHIPMENT_FLOW,
  SHIPMENT_STATE_FOR_ORDER
} from '../fulfilment/flows.js';

export const MOCK_EXPRESS_CARRIER = 'mock-express';
export const MOCK_EXPRESS_STATE_FOR = Object.freeze({
  COLLECTED: 'picked_up',
  AT_HUB: 'in_transit',
  ON_VAN: 'out_for_delivery',
  DROPPED_OFF: 'delivered'
});

const json = (status, body) => ({ status, body });

function validSecret(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || expected.length === 0) return false;
  const actualBytes = Buffer.from(provided);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

function validateEvent(event) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return 'Event body must be an object';
  for (const field of ['event_id', 'tracking', 'status', 'occurred_at']) {
    if (typeof event[field] !== 'string' || !event[field].trim()) return `${field} is required`;
  }
  if (!Object.hasOwn(MOCK_EXPRESS_STATE_FOR, event.status)) return 'Unknown Mock Express status';
  const occurredAt = new Date(event.occurred_at);
  if (!Number.isFinite(occurredAt.getTime())) return 'occurred_at must be a valid timestamp';
  return null;
}

export function createMongoWebhookRepository({ carrierEvents = CarrierEvent, orders = Order } = {}) {
  return {
    async claim({ carrier, event }) {
      try {
        const row = await carrierEvents.create({
          carrier,
          eventId: event.event_id,
          tracking: event.tracking,
          status: event.status,
          occurredAt: new Date(event.occurred_at),
          state: 'processing'
        });
        return { claimed: true, key: row._id.toString(), state: row.state };
      } catch (error) {
        if (error.code !== 11000) throw error;
        const row = await carrierEvents.findOne({ carrier, eventId: event.event_id });
        return { claimed: false, key: row?._id.toString(), state: row?.state };
      }
    },
    findShipment: trackingNumber => orders.findOne({ trackingNumber }),
    async applyEvent({ shipment, event, expectedState, nextState, nextOrderStatus, occurredAt, failedDeliveryAttempts }) {
      const stateMatch = shipment.shipmentState === undefined
        ? { shipmentState: { $exists: false } }
        : { shipmentState: expectedState };
      const updated = await orders.findOneAndUpdate({
        _id: shipment._id,
        ...stateMatch,
        'shipmentHistory.eventId': { $ne: event.event_id },
        $or: [
          { lastCarrierEventAt: { $exists: false } },
          { lastCarrierEventAt: { $lt: occurredAt } }
        ]
      }, {
        $set: {
          shipmentState: nextState,
          status: nextOrderStatus,
          lastCarrierEventAt: occurredAt,
          failedDeliveryAttempts
        },
        $push: {
          shipmentHistory: {
            eventId: event.event_id,
            carrier: MOCK_EXPRESS_CARRIER,
            status: event.status,
            shipmentState: nextState,
            occurredAt
          }
        }
      }, { new: true, runValidators: true });
      return updated ? { applied: true, shipment: updated } : { applied: false };
    },
    async finishClaim(key, state, response) {
      await carrierEvents.updateOne({ _id: key }, { $set: { state, response } });
    },
    async releaseClaim(key) {
      if (key) await carrierEvents.deleteOne({ _id: key, state: 'processing' });
    }
  };
}

export async function recordShipmentNotification({ event, shipment, nextState, model = ShipmentNotification }) {
  const eventKey = `${MOCK_EXPRESS_CARRIER}:${event.event_id}`;
  const notification = {
    eventKey,
    carrier: MOCK_EXPRESS_CARRIER,
    eventId: event.event_id,
    tracking: event.tracking,
    shipmentState: nextState,
    message: `Shipment ${event.tracking} moved to ${nextState}`
  };
  try {
    await model.updateOne({ eventKey }, { $setOnInsert: notification }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
}

export function createCarrierWebhookReceiver({
  secret = process.env.MOCK_EXPRESS_WEBHOOK_SECRET,
  repository = createMongoWebhookRepository(),
  notify = recordShipmentNotification
} = {}) {
  return async ({ headers = {}, body } = {}) => {
    if (!validSecret(headers['x-carrier-secret'], secret)) {
      return json(401, { success: false, error: 'Invalid carrier secret' });
    }
    const validationError = validateEvent(body);
    if (validationError) return json(400, { success: false, error: validationError });

    let claim;
    try {
      claim = await repository.claim({ carrier: MOCK_EXPRESS_CARRIER, event: body });
    } catch {
      return json(503, { success: false, error: 'Webhook storage unavailable' });
    }

    if (!claim.claimed) {
      if (claim.state === 'processing') {
        return json(503, { success: false, error: 'Event is already processing; retry later' });
      }
      return json(200, { success: true, duplicate: true });
    }

    try {
      const shipment = await repository.findShipment(body.tracking);
      if (!shipment) {
        const result = { success: false, error: 'Unknown tracking number' };
        await repository.finishClaim(claim.key, 'rejected', result);
        return json(404, result);
      }

      const eventTime = new Date(body.occurred_at);
      const priorEvent = shipment.shipmentHistory?.find(entry =>
        entry.eventId === body.event_id && entry.carrier === MOCK_EXPRESS_CARRIER
      );
      if (priorEvent) {
        await notify({ event: body, shipment, nextState: priorEvent.shipmentState });
        await repository.finishClaim(claim.key, 'applied', { success: true, recovered: true });
        return json(200, { success: true, duplicate: true, recovered: true });
      }

      if (shipment.lastCarrierEventAt && eventTime <= new Date(shipment.lastCarrierEventAt)) {
        const result = { success: true, ignored: 'stale' };
        await repository.finishClaim(claim.key, 'ignored', result);
        return json(200, result);
      }

      const nextState = MOCK_EXPRESS_STATE_FOR[body.status];
      const currentState = shipment.shipmentState || SHIPMENT_STATE_FOR_ORDER[shipment.status] || 'created';
      move(SHIPMENT_FLOW, currentState, nextState, 'shipment', {
        failedDeliveryAttempts: shipment.failedDeliveryAttempts || 0
      });
      const nextOrderStatus = ORDER_STATUS_FOR[nextState];
      if (nextOrderStatus !== shipment.status) {
        move(ORDER_FLOW, shipment.status, nextOrderStatus, 'order');
      }

      const failedDeliveryAttempts = Math.min(
        3,
        (shipment.failedDeliveryAttempts || 0) +
          (currentState === 'out_for_delivery' && nextState === 'in_transit' ? 1 : 0)
      );
      const write = await repository.applyEvent({
        shipment,
        event: body,
        expectedState: currentState,
        nextState,
        nextOrderStatus,
        occurredAt: eventTime,
        failedDeliveryAttempts
      });
      if (!write.applied) {
        await repository.releaseClaim(claim.key);
        return json(503, { success: false, error: 'Shipment changed during event processing; retry' });
      }

      await notify({ event: body, shipment: write.shipment, nextState });
      const result = { success: true, next: nextState };
      await repository.finishClaim(claim.key, 'applied', result);
      return json(200, result);
    } catch (error) {
      try {
        await repository.releaseClaim(claim.key);
      } catch {
        // Keep the carrier-facing result retryable if claim cleanup also fails.
      }
      if (error instanceof InvalidTransitionError) {
        return json(409, { success: false, error: error.message });
      }
      return json(503, { success: false, error: 'Webhook processing failed; retry later' });
    }
  };
}
