import type { Order } from "./types";

export type ApiFieldErrors = Partial<Record<"customer" | "product" | "note", string>>;

export class ApiRequestError extends Error {
  readonly status: number;
  readonly fields?: ApiFieldErrors;

  constructor(message: string, status: number, fields?: ApiFieldErrors) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.fields = fields;
  }
}

async function parseResponse(response: Response): Promise<unknown> {
  return response.json().catch(() => ({}));
}

export async function getOrders(): Promise<Order[]> {
  const response = await fetch("/api/orders");
  const result = await parseResponse(response) as { data?: Order[]; error?: string };

  if (!response.ok) {
    throw new ApiRequestError(result.error ?? "Failed to fetch orders", response.status);
  }

  return result.data ?? [];
}

export async function postOrder(
  customer: string,
  product: string,
  idempotencyKey: string,
): Promise<Order> {
  const response = await fetch("/api/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ customer, product }),
  });
  const result = await parseResponse(response) as {
    id?: string;
    customer?: string;
    product?: string;
    status?: Order["status"];
    error?: string;
    fields?: ApiFieldErrors;
  };

  if (!response.ok) {
    throw new ApiRequestError(
      result.error ?? "Could not save the order.",
      response.status,
      result.fields,
    );
  }

  if (!result.id || !result.customer || !result.product || !result.status) {
    throw new ApiRequestError("The server returned an invalid order.", response.status);
  }

  return {
    id: result.id,
    customer: result.customer,
    product: result.product,
    status: result.status,
  };
}

export async function updateOrderStatus(
  id: string,
  status: Order["status"],
): Promise<void> {
  const response = await fetch(`/api/orders/${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ status }),
  });

  if (!response.ok) {
    throw new ApiRequestError("Failed to update order", response.status);
  }
}
