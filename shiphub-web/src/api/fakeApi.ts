import { ApiRequestError, postOrder } from "../api";
import { MAX_DELIVERY_NOTE_LENGTH, type OrderFormValues } from "../lib/orderValidation";
import type { Order } from "../types";

const NOTE_STORAGE_PREFIX = "shiphub.delivery-note.";

function readStoredNote(orderId: string): string | undefined {
  try {
    return window.localStorage.getItem(`${NOTE_STORAGE_PREFIX}${orderId}`) ?? undefined;
  } catch {
    return undefined;
  }
}

export function attachFakeDeliveryNotes(orders: Order[]): Order[] {
  return orders.map((order) => ({ ...order, note: readStoredNote(order.id) }));
}

/** The REST API has no note field, so this adapter simulates Module 5 note support locally. */
export async function createOrderWithNote(
  values: OrderFormValues,
  idempotencyKey: string,
): Promise<Order> {
  const note = values.note.trim();
  if (note.length > MAX_DELIVERY_NOTE_LENGTH) {
    throw new ApiRequestError(
      "Please correct the highlighted field.",
      400,
      { note: `Delivery note must be ${MAX_DELIVERY_NOTE_LENGTH} characters or fewer.` },
    );
  }

  const order = await postOrder(values.customer.trim(), values.product.trim(), idempotencyKey);
  try {
    window.localStorage.setItem(`${NOTE_STORAGE_PREFIX}${order.id}`, note);
  } catch {
    // The order still succeeds if browser storage is unavailable.
  }
  return { ...order, note };
}
