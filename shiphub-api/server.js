import express from 'express';
import cors from 'cors';
import { getAllOrders, getOrderById, createOrder, updateOrder, getOrdersByStatus, deleteOrder } from './order-store.js';
import { PORT } from './config.js';
import { logger } from './logger.js';
import { notFound } from './notFound.js';
import { errorHandler } from './errorHandler.js';
import { HttpError } from './HttpError.js';
import { connectDB } from './db.js';
import Order from './order-model.js';
import { requestRoadRunnerRates } from './roadRunnerAdapter.js';
import { InvalidTransitionError, move, ORDER_FLOW, ORDER_STATUS_FOR, SHIPMENT_FLOW, SHIPMENT_STATE_FOR_ORDER } from './fulfilment/flows.js';
import { createCarrierWebhookReceiver } from './webhooks/carrierWebhookReceiver.js';
import { assertJwtConfiguration, authenticate, login, ownedOrder, requireRole } from './auth.js';
import { fileURLToPath } from 'node:url';
export const app = express();
const MAX_ORDER_FIELD_LENGTH = 200;
app.use((req, res, next) => {
  const startTime = Date.now();

  logger.debug(`${req.method} ${req.path} - Request received`);

  res.on('finish', () => {
    const duration = Date.now() - startTime;

    const message = `${req.method} ${req.path} - Status: ${res.statusCode} - ${duration}ms`;

    if (res.statusCode >= 500) {
      logger.error(message);
    } else if (res.statusCode >= 400) {
      logger.warn(message);
    } else {
      logger.info(message);
    }
  });
  next();
});
app.use(cors());
app.use(express.json());
app.get('/health', (_req, res) => {
  if (Order.db.readyState !== 1) {
    return res.status(503).json({ success: false, service: 'shiphub-api', status: 'unhealthy' });
  }
  return res.json({ success: true, service: 'shiphub-api', status: 'healthy' });
});
app.post('/auth/login', login);
const receiveMockExpressWebhook = createCarrierWebhookReceiver({
  secret: process.env.MOCK_EXPRESS_WEBHOOK_SECRET
});
app.post('/webhooks/carrier/mock-express', async (req, res) => {
  const result = await receiveMockExpressWebhook({ headers: req.headers, body: req.body });
  return res.status(result.status).json(result.body);
});
app.get('/rates', authenticate, async (req, res) => {
  const pickup = String(req.query.pickup ?? '');
  const drop = String(req.query.drop ?? '');
  const grams = Number(req.query.grams);
  if (!/^\d{6}$/.test(pickup) || !/^\d{6}$/.test(drop) || !Number.isSafeInteger(grams) || grams <= 0) {
    throw new HttpError(400, 'pickup and drop must be 6-digit pincodes and grams must be a positive integer');
  }

  try {
    const rates = await requestRoadRunnerRates({ pickup, drop, grams });
    return res.json({ success: true, rates });
  } catch (error) {
    const status = error.code === 'CARRIER_REQUEST_FAILED' ? 502 : 503;
    return res.status(status).json({
      success: false,
      error: { code: error.code || 'CARRIER_UNAVAILABLE', message: error.message }
    });
  }
});
app.patch('/shipments/:id/state', authenticate, ownedOrder, async (req, res) => {
  const order = req.order;

  const stateForLegacyOrder = SHIPMENT_STATE_FOR_ORDER[order.status] || 'created';
  const currentShipmentState = order.shipmentState || stateForLegacyOrder;
  const nextShipmentState = req.body?.next;
  try {
    const failedAttempts = order.failedDeliveryAttempts || 0;
    move(SHIPMENT_FLOW, currentShipmentState, nextShipmentState, 'shipment', {
      failedDeliveryAttempts: failedAttempts
    });
    const nextOrderStatus = ORDER_STATUS_FOR[nextShipmentState];
    if (nextOrderStatus !== order.status) {
      move(ORDER_FLOW, order.status, nextOrderStatus, 'order');
    }
    const recordsFailedAttempt = currentShipmentState === 'out_for_delivery' &&
      ['in_transit', 'returned'].includes(nextShipmentState);
    const nextFailedAttempts = recordsFailedAttempt
      ? Math.min(3, failedAttempts + 1)
      : failedAttempts;
    const updated = await Order.findOneAndUpdate(
      { id: req.params.id },
      { $set: {
        shipmentState: nextShipmentState,
        status: nextOrderStatus,
        failedDeliveryAttempts: nextFailedAttempts
      } },
      { new: true, runValidators: true }
    ).select('-_id');
    return res.json({
      success: true,
      next: updated.shipmentState,
      data: {
        id: updated.id,
        status: updated.status,
        shipmentState: updated.shipmentState,
        failedDeliveryAttempts: updated.failedDeliveryAttempts
      }
    });
  } catch (error) {
    if (error instanceof InvalidTransitionError) {
      return res.status(409).json({ success: false, error: error.message });
    }
    throw error;
  }
});

app.get('/orders', authenticate, async (req, res) => {
  const { status, priority } = req.query;
  const sellerId = req.auth.role === 'admin' ? undefined : req.auth.sellerId;

  if (status !== undefined) {
    const allowedStatuses = [
      'Pending',
      'Processing',
      'Shipped',
      'Delivered',
      'Cancelled'
    ];

    if (!allowedStatuses.includes(status)) {
      throw new HttpError(400, 'Invalid order status');
    }

    const orders = await getOrdersByStatus(status, sellerId);

    return res.json({
      success: true,
      data: orders
    });
  }
  if (priority !== undefined) {
    const allowedPriorities = ['low', 'normal', 'high'];

    if (!allowedPriorities.includes(priority)) {
      throw new HttpError(
        400,
        'Invalid priority. Allowed values are low, normal, high'
      );
    }

    const orders = await Order.find({ priority, ...(sellerId ? { sellerId } : {}) }).select('-_id');

    return res.json({
      success: true,
      data: orders
    });
  }
  const orders = await getAllOrders({ sellerId });

  return res.json({
    success: true,
    data: orders
  });
});

app.get('/orders/:id', authenticate, ownedOrder, (req, res) => {
  return res.json(req.order);
});

app.post('/orders', authenticate, async (req, res) => {
  const { customer, product } = req.body ?? {};
  if (
    typeof customer !== 'string' ||
    !customer.trim() ||
    customer.trim().length > MAX_ORDER_FIELD_LENGTH ||
    typeof product !== 'string' ||
    !product.trim() ||
    product.trim().length > MAX_ORDER_FIELD_LENGTH
  ) {
    throw new HttpError(400, 'Customer and product must be non-empty strings no longer than 200 characters.');
  }
  const rawKey = req.get('Idempotency-Key');
  const idempotencyKey = rawKey?.trim();
  if (rawKey !== undefined && !idempotencyKey) {
    throw new HttpError(400, 'Idempotency-Key must not be empty');
  }
  const result = await createOrder(
    customer.trim(),
    product.trim(),
    idempotencyKey,
    req.auth.sellerId
  );
  return res.status(result.replayed ? 200 : 201).json(result.order);
});

app.patch('/orders/:id', authenticate, ownedOrder, async (req, res) => {
  const { id } = req.params;
  const updates = req.body;
  const existingOrder = req.order;

  if (
    !updates ||
    typeof updates !== 'object' ||
    Array.isArray(updates) ||
    Object.keys(updates).length === 0
  ) {
    throw new HttpError(400, 'Updated data is required');
  }

  const allowedFields = ['customer', 'product', 'status'];

  if (Object.keys(updates).some(field => !allowedFields.includes(field))) {
    throw new HttpError(400, 'Unknown fields are not allowed');
  }

  for (const field of ['customer', 'product']) {
    if (
      field in updates &&
      (typeof updates[field] !== 'string' ||
        !updates[field].trim() ||
        updates[field].trim().length > MAX_ORDER_FIELD_LENGTH)
    ) {
      throw new HttpError(400, `${field} must be non-empty and no longer than 200 characters`);
    }
  }

  const allowedStatuses = [
    'Pending',
    'Processing',
    'Shipped',
    'Delivered',
    'Cancelled'
  ];

  if (
    'status' in updates &&
    !allowedStatuses.includes(updates.status)
  ) {
    throw new HttpError(400, 'Invalid order status');
  }

  if ('status' in updates && updates.status !== existingOrder.status) {
    try {
      move(ORDER_FLOW, existingOrder.status, updates.status, 'order');
      const currentShipmentState = existingOrder.shipmentState || SHIPMENT_STATE_FOR_ORDER[existingOrder.status];
      const nextShipmentState = SHIPMENT_STATE_FOR_ORDER[updates.status];
      if (nextShipmentState && nextShipmentState !== currentShipmentState) {
        move(SHIPMENT_FLOW, currentShipmentState, nextShipmentState, 'shipment');
      }
    } catch (error) {
      if (error instanceof InvalidTransitionError) {
        return res.status(409).json({ success: false, error: error.message });
      }
      throw error;
    }
  }

  const updatedOrder = { ...updates };

  if ('status' in updates && updates.status !== existingOrder.status) {
    const currentShipmentState = existingOrder.shipmentState || SHIPMENT_STATE_FOR_ORDER[existingOrder.status];
    const nextShipmentState = SHIPMENT_STATE_FOR_ORDER[updates.status];
    if (nextShipmentState) updatedOrder.shipmentState = nextShipmentState;
    else if (currentShipmentState) updatedOrder.shipmentState = currentShipmentState;
  }

  if (updatedOrder.customer !== undefined) {
    updatedOrder.customer = updatedOrder.customer.trim();
  }

  if (updatedOrder.product !== undefined) {
    updatedOrder.product = updatedOrder.product.trim();
  }

  const result = await updateOrder(id, updatedOrder);

  return res.json({
    success: true,
    data: result
  });
});

app.delete('/orders/:id', authenticate, requireRole('admin'), async (req, res) => {
  const deleted = await deleteOrder(req.params.id);
  if (!deleted) return res.status(404).json({ success: false, error: 'Order not found' });
  return res.json({ success: true, data: { id: deleted.id } });
});
app.use(notFound);
app.use(errorHandler);
async function startServer() {
  assertJwtConfiguration();
  await connectDB();

  const server = app.listen(PORT, () => {
    logger.info(`ShipHub API running at http://localhost:${PORT}`);
  });

  server.on('error', (err) => {
    logger.error(`Server listen error: ${err.message}`);
    process.exit(1);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer();
}
