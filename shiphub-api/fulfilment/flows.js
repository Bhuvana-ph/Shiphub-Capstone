export const SHIPMENT_FLOW = Object.freeze({
  created: ['label_created'],
  label_created: ['picked_up'],
  picked_up: ['in_transit'],
  in_transit: ['out_for_delivery'],
  out_for_delivery: ['delivered', 'in_transit', 'returned'],
  delivered: [],
  returned: []
});

export const ORDER_FLOW = Object.freeze({
  Pending: ['Processing', 'Cancelled'],
  Processing: ['Shipped', 'Cancelled'],
  Shipped: ['Delivered', 'Cancelled'],
  Delivered: [],
  Cancelled: []
});

// A return is still a shipped order: shipment state describes its physical path.
export const ORDER_STATUS_FOR = Object.freeze({
  created: 'Pending',
  label_created: 'Processing',
  picked_up: 'Shipped',
  in_transit: 'Shipped',
  out_for_delivery: 'Shipped',
  delivered: 'Delivered',
  returned: 'Shipped'
});

export const SHIPMENT_STATE_FOR_ORDER = Object.freeze({
  Pending: 'created',
  Processing: 'label_created',
  Shipped: 'picked_up',
  Delivered: 'delivered'
});

export class InvalidTransitionError extends Error {
  constructor(entity, from, to, message = `Cannot transition ${entity} from ${from} to ${to}`) {
    super(message);
    this.name = 'InvalidTransitionError';
    this.entity = entity;
    this.from = from;
    this.to = to;
  }
}

export function move(flow, from, to, entity = 'state', context = {}) {
  if (
    entity === 'shipment' &&
    from === 'out_for_delivery' &&
    to === 'returned' &&
    (context.failedDeliveryAttempts || 0) + 1 < 3
  ) {
    throw new InvalidTransitionError(
      entity,
      from,
      to,
      'Cannot transition shipment to returned before three failed delivery attempts'
    );
  }
  if (!Object.hasOwn(flow, from) || !flow[from].includes(to)) {
    throw new InvalidTransitionError(entity, from, to);
  }
  return to;
}
