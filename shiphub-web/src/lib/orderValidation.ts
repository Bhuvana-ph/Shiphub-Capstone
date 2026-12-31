export const MAX_DELIVERY_NOTE_LENGTH = 200;

export interface OrderFormValues {
  customer: string;
  product: string;
  note: string;
}

export type OrderField = keyof OrderFormValues;
export type OrderFieldErrors = Partial<Record<OrderField, string>>;

export function validateOrderForm(values: OrderFormValues): OrderFieldErrors {
  const errors: OrderFieldErrors = {};

  if (!values.customer.trim()) {
    errors.customer = "Customer name is required.";
  }
  if (!values.product.trim()) {
    errors.product = "Product is required.";
  }
  if (values.note.trim().length > MAX_DELIVERY_NOTE_LENGTH) {
    errors.note = `Delivery note must be ${MAX_DELIVERY_NOTE_LENGTH} characters or fewer.`;
  }

  return errors;
}
