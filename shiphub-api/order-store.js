import Order from './order-model.js';
import { HttpError } from './HttpError.js';

export async function getAllOrders({ sellerId } = {}) {
  return await Order.find(sellerId ? { sellerId } : {}).select('-_id');
}

export async function getOrderById(id) {
  return await Order.findOne({ id }).select('-_id');
}

export async function createOrder(customer, product, idempotencyKey, sellerId) {
  if (idempotencyKey) {
    const existingOrder = await Order.findOne({ idempotencyKey });

    if (existingOrder) {
      if (String(existingOrder.sellerId) !== String(sellerId)) {
        throw new HttpError(409, 'Idempotency-Key is unavailable');
      }
      return {
        order: existingOrder.toJSON(),
        replayed: true
      };
    }
  }
  try {
    const order = await Order.create({
      id: `ORD-${Date.now()}`,
      customer,
      product,
      sellerId,
      status: 'Pending',
      shipmentState: 'created',
      ...(idempotencyKey ? { idempotencyKey } : {})
    });
    return {
      order: order.toJSON(),
      replayed: false
    };
  } catch (error) {
    if (error.code === 11000 && idempotencyKey) {
      const existingOrder = await Order.findOne({ idempotencyKey });

      if (existingOrder) {
        if (String(existingOrder.sellerId) !== String(sellerId)) {
          throw new HttpError(409, 'Idempotency-Key is unavailable');
        }
        return {
          order: existingOrder.toJSON(),
          replayed: true
        };
      }
    }

    throw error;
  }
}
export async function updateOrder(id, updates) {
  return await Order.findOneAndUpdate(
    { id },
    { $set: updates },
    { new: true, runValidators: true }
  ).select('-_id');
}

export async function getOrdersByStatus(status, sellerId) {
  if (!status) {
    return getAllOrders({ sellerId });
  }

  return await Order.find({ status, ...(sellerId ? { sellerId } : {}) }).select('-_id');
}

export async function deleteOrder(id) {
  return await Order.findOneAndDelete({ id }).select('-_id');
}
export async function getHighPriorityOrders() {
  return await Order.find({ priority: 'high' })
    .sort({ createdAt: -1, id: 1 })
    .limit(20)
    .select('-_id');
}
export async function listOrders({ sellerId, status, limit }) {
  const filter = {};

  if (sellerId) {
    filter.sellerId = sellerId;
  }

  if (status) {
    filter.status = status;
  }

  let query = Order.find(filter).sort({ createdAt: -1, id: 1 }).select('-_id');

  if (limit !== undefined) {
    query = query.limit(limit);
  }

  return await query;
}
