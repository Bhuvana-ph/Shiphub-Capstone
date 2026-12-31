// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import CreateOrderForm from "./CreateOrderForm";
import type { Order } from "../types";

const savedOrder: Order = {
  id: "ORD-TEST-1",
  customer: "Riya",
  product: "Books",
  status: "Pending",
};

function setup(onSave = vi.fn().mockResolvedValue(savedOrder)) {
  const user = userEvent.setup();
  render(<CreateOrderForm onSave={onSave} />);
  return { user, onSave };
}

async function fillRequiredFields(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole("textbox", { name: "Customer name" }), "Riya");
  await user.type(screen.getByRole("textbox", { name: "Product" }), "Books");
}

afterEach(() => cleanup());

describe("delivery note order form", () => {
  it("accepts an empty optional note", async () => {
    const { user, onSave } = setup();
    await fillRequiredFields(user);
    await user.click(screen.getByRole("button", { name: "Save order" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(onSave.mock.calls[0][0].note).toBe("");
  });

  it("accepts exactly 200 trimmed characters", async () => {
    const { user, onSave } = setup();
    await fillRequiredFields(user);
    const note = screen.getByRole("textbox", { name: "Delivery note" });
    await user.type(note, "x".repeat(200));
    await user.click(screen.getByRole("button", { name: "Save order" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(onSave.mock.calls[0][0].note).toHaveLength(200);
  });

  it("ignores leading and trailing note spaces when saving", async () => {
    const { user, onSave } = setup();
    await fillRequiredFields(user);
    await user.type(screen.getByRole("textbox", { name: "Delivery note" }), "  Leave at reception  ");
    await user.click(screen.getByRole("button", { name: "Save order" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(onSave.mock.calls[0][0].note).toBe("Leave at reception");
  });

  it("shows the 201-character validation error only after submit", async () => {
    const { user, onSave } = setup();
    await fillRequiredFields(user);
    const note = screen.getByRole("textbox", { name: "Delivery note" });
    await user.type(note, "x".repeat(201));
    expect(screen.queryByText("Delivery note must be 200 characters or fewer.")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save order" }));
    expect(await screen.findByText("Delivery note must be 200 characters or fewer.")).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("clears the note error as soon as the corrected value is valid", async () => {
    const { user } = setup();
    await fillRequiredFields(user);
    const note = screen.getByRole("textbox", { name: "Delivery note" });
    await user.type(note, "x".repeat(201));
    await user.click(screen.getByRole("button", { name: "Save order" }));
    expect(await screen.findByText("Delivery note must be 200 characters or fewer.")).toBeTruthy();
    await user.clear(note);
    await user.type(note, "x".repeat(200));
    expect(screen.queryByText("Delivery note must be 200 characters or fewer.")).toBeNull();
    expect(note.getAttribute("aria-invalid")).toBeNull();
  });

  it("shows a server 400 fields.note error on the note and summary link", async () => {
    const onSave = vi.fn().mockRejectedValue({
      status: 400,
      fields: { note: "The delivery note was rejected by the API." },
    });
    const { user } = setup(onSave);
    await fillRequiredFields(user);
    await user.type(screen.getByRole("textbox", { name: "Delivery note" }), "Keep at reception");
    await user.click(screen.getByRole("button", { name: "Save order" }));
    const note = screen.getByRole("textbox", { name: "Delivery note" });
    expect(await screen.findByText("The delivery note was rejected by the API.")).toBeTruthy();
    expect(note.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("link", { name: /Delivery note:/ }).getAttribute("href")).toBe("#delivery-note");
  });

  it("preserves values and retries with the same idempotency key", async () => {
    const onSave = vi.fn()
      .mockRejectedValueOnce(new Error("temporary network failure"))
      .mockResolvedValueOnce(savedOrder);
    const { user } = setup(onSave);
    await fillRequiredFields(user);
    const note = screen.getByRole("textbox", { name: "Delivery note" });
    await user.type(note, "Leave at reception");
    await user.click(screen.getByRole("button", { name: "Save order" }));
    expect(await screen.findByText(/Your values are still here/)).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Customer name" }) as HTMLInputElement).value).toBe("Riya");
    expect((screen.getByRole("textbox", { name: "Product" }) as HTMLInputElement).value).toBe("Books");
    expect((note as HTMLTextAreaElement).value).toBe("Leave at reception");
    await user.click(screen.getByRole("button", { name: "Try Again" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(onSave.mock.calls[1][1]).toBe(onSave.mock.calls[0][1]);
    expect(onSave.mock.calls[1][0].note).toBe("Leave at reception");
    expect(await screen.findByText("Order saved.")).toBeTruthy();
  });

  it("shows busy state and blocks duplicate submissions", async () => {
    let finish!: (order: Order) => void;
    const pending = new Promise<Order>((resolve) => { finish = resolve; });
    const onSave = vi.fn().mockReturnValue(pending);
    const { user } = setup(onSave);
    await fillRequiredFields(user);
    const button = screen.getByRole("button", { name: "Save order" });
    await user.click(button);
    expect(await screen.findByText("Saving order...")).toBeTruthy();
    expect(button.hasAttribute("disabled")).toBe(true);
    await user.click(button);
    expect(onSave).toHaveBeenCalledOnce();
    finish(savedOrder);
    await screen.findByText("Order saved.");
  });

  it("passes an axe accessibility check", async () => {
    const { container } = render(<CreateOrderForm onSave={vi.fn().mockResolvedValue(savedOrder)} />);
    const results = await axe.run(container);
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  });

  it("supports keyboard navigation, error-summary focus, and retry", async () => {
    const onSave = vi.fn()
      .mockRejectedValueOnce({ status: 400, fields: { note: "Use a shorter note." } })
      .mockResolvedValueOnce(savedOrder);
    const { user } = setup(onSave);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Customer name" }));
    await user.keyboard("Riya");
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Product" }));
    await user.keyboard("Books");
    await user.tab();
    const note = screen.getByRole("textbox", { name: "Delivery note" });
    expect(document.activeElement).toBe(note);
    await user.keyboard("Leave at reception");
    await user.tab();
    const saveButton = screen.getByRole("button", { name: "Save order" });
    expect(document.activeElement).toBe(saveButton);
    await user.keyboard("{Enter}");
    const summaryLink = await screen.findByRole("link", { name: /Delivery note:/ });
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(summaryLink);
    await user.keyboard("{Enter}");
    expect(window.location.hash).toBe("#delivery-note");
    await user.tab();
    await user.tab();
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Try Again" }));
    await user.keyboard("{Enter}");
    await screen.findByText("Order saved.");
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave.mock.calls[1][1]).toBe(onSave.mock.calls[0][1]);
  });
});
