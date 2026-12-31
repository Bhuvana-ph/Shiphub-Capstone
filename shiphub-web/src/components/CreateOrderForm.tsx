import { useRef, useState, type FormEvent } from "react";
import { ApiRequestError, type ApiFieldErrors } from "../api";
import {
  MAX_DELIVERY_NOTE_LENGTH,
  validateOrderForm,
  type OrderField,
  type OrderFieldErrors,
  type OrderFormValues,
} from "../lib/orderValidation";
import type { Order } from "../types";
import TextAreaField from "./TextAreaField";
import TextField from "./TextField";

const EMPTY_VALUES: OrderFormValues = { customer: "", product: "", note: "" };
const FIELD_LABELS: Record<OrderField, string> = {
  customer: "Customer name",
  product: "Product",
  note: "Delivery note",
};

type CreateOrderFormProps = {
  onSave: (values: OrderFormValues, idempotencyKey: string) => Promise<Order>;
};

function createIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `shiphub-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function fieldErrorsFrom(error: unknown): ApiFieldErrors {
  if (error instanceof ApiRequestError && error.fields) return error.fields;
  if (error && typeof error === "object" && "fields" in error) {
    const fields = (error as { fields?: ApiFieldErrors }).fields;
    if (fields) return fields;
  }
  return {};
}

export default function CreateOrderForm({ onSave }: CreateOrderFormProps) {
  const [values, setValues] = useState<OrderFormValues>(EMPTY_VALUES);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [serverErrors, setServerErrors] = useState<ApiFieldErrors>({});
  const [saveError, setSaveError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const idempotencyKey = useRef<string | null>(null);
  const savingRef = useRef(false);

  const clientErrors: OrderFieldErrors = submitted ? validateOrderForm(values) : {};
  const errors: OrderFieldErrors = { ...clientErrors, ...serverErrors };
  const visibleErrors = (Object.entries(errors) as [OrderField, string | undefined][])
    .filter((entry): entry is [OrderField, string] => Boolean(entry[1]));

  function updateField(field: OrderField, value: string) {
    const nextValues = { ...values, [field]: value };
    setValues(nextValues);
    setServerErrors((previous) => {
      const next = { ...previous };
      delete next[field];
      return next;
    });
    setSaveError("");
    setStatusMessage("");
    if (saveFailed) {
      setSaveFailed(false);
      idempotencyKey.current = null;
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current) return;

    setSubmitted(true);
    setSaveError("");
    setStatusMessage("");
    const nextErrors = validateOrderForm(values);
    if (Object.keys(nextErrors).length > 0) {
      const firstInvalid = Object.keys(nextErrors)[0] as OrderField;
      const fieldId = firstInvalid === "note" ? "delivery-note" : firstInvalid;
      document.getElementById(fieldId)?.focus();
      return;
    }

    idempotencyKey.current ??= createIdempotencyKey();
    savingRef.current = true;
    setSaving(true);
    setServerErrors({});
    setStatusMessage("Saving order...");

    try {
      await onSave({ ...values, customer: values.customer.trim(), product: values.product.trim(), note: values.note.trim() }, idempotencyKey.current);
      setValues(EMPTY_VALUES);
      setSubmitted(false);
      setServerErrors({});
      setSaveFailed(false);
      idempotencyKey.current = null;
      setSaveError("");
      setStatusMessage("Order saved.");
    } catch (error) {
      const fieldErrors = fieldErrorsFrom(error);
      setServerErrors(fieldErrors);
      setSaveFailed(true);
      setSaveError("We couldn't save the order. Your values are still here. Try again.");
      setStatusMessage("Save failed. Your entered values are preserved.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <section className="order-form-card" aria-labelledby="create-order-heading">
      <h2 id="create-order-heading">Create an order</h2>
      <p className="form-intro">Enter the order details and an optional delivery note.</p>

      {(saveError || visibleErrors.length > 0) && (
        <div className="error-summary" role="alert" aria-labelledby="error-summary-heading">
          <h3 id="error-summary-heading">{saveError ? "Order could not be saved" : "Check these fields"}</h3>
          {saveError && <p>{saveError}</p>}
          {visibleErrors.length > 0 && (
            <ul>
              {visibleErrors.map(([field, message]) => (
                <li key={field}>
                  <a href={`#${field === "note" ? "delivery-note" : field}`}>
                    {FIELD_LABELS[field]}: {message}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <TextField
          id="customer"
          label="Customer name"
          hint="Enter the customer name."
          value={values.customer}
          error={errors.customer}
          required
          disabled={saving}
          autoComplete="name"
          onChange={(value) => updateField("customer", value)}
        />
        <TextField
          id="product"
          label="Product"
          hint="Enter the product being shipped."
          value={values.product}
          error={errors.product}
          disabled={saving}
          required
          onChange={(value) => updateField("product", value)}
        />
        <TextAreaField
          id="delivery-note"
          label="Delivery note"
          hint={`Optional. Up to ${MAX_DELIVERY_NOTE_LENGTH} characters.`}
          value={values.note}
          error={errors.note}
          disabled={saving}
          onChange={(value) => updateField("note", value)}
        />
        <div className="form-actions">
          <button type="submit" disabled={saving}>
            {saving ? "Saving..." : saveFailed ? "Try Again" : "Save order"}
          </button>
          <p className="save-status" role="status" aria-live="polite">{statusMessage}</p>
        </div>
      </form>
    </section>
  );
}
