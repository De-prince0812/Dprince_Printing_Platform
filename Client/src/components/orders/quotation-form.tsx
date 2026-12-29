"use client";

import { useState } from "react";
import type { FormEvent } from "react";

import { toPayload, type Quote, type QuoteDraft } from "@/lib/quotations";
import type { OrderDetail } from "@/lib/orders";

const input = "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm";
const link = "text-xs font-semibold text-brand hover:underline";
const naira = (kobo: number) => String(kobo / 100);

// A revision starts from the last version; a first quotation starts from the order's items.
const startDraft = (order: OrderDetail, last?: Quote): QuoteDraft => ({
  items: last
    ? last.items.map((i) => ({ description: i.description, quantity: String(i.quantity), unitPrice: naira(i.unitPrice) }))
    : order.items.map((i) => ({ description: i.name, quantity: String(i.quantity ?? ""), unitPrice: "" })),
  charges: last?.charges.map((c) => ({ description: c.description, amount: naira(c.amount) })) ?? [],
  discountType: last?.discount.type ?? "none",
  discountValue: !last || last.discount.type === "none" ? "" :
    last.discount.type === "fixed" ? naira(last.discount.value) : String(last.discount.value),
  distanceKm: last?.delivery ? String(last.delivery.distanceMetres / 1000) : "",
  overrideFee: last?.delivery?.overrideReason ? naira(last.delivery.fee) : "",
  overrideReason: last?.delivery?.overrideReason ?? "",
});

export function QuotationForm({ order, last, busy, onSend }: {
  order: OrderDetail;
  last?: Quote;
  busy: boolean;
  onSend: (payload: unknown) => void;
}) {
  const [draft, setDraft] = useState(() => startDraft(order, last));
  const delivering = order.fulfillmentMethod === "delivery";
  const set = (changes: Partial<QuoteDraft>) => setDraft((d) => ({ ...d, ...changes }));

  const row = <K extends "items" | "charges">(key: K, index: number, changes: Partial<QuoteDraft[K][number]>) =>
    set({ [key]: draft[key].map((r, i) => (i === index ? { ...r, ...changes } : r)) });
  const remove = (key: "items" | "charges", index: number) =>
    set({ [key]: draft[key].filter((_, i) => i !== index) });

  function submit(event: FormEvent) {
    event.preventDefault();
    onSend(toPayload(draft, delivering));
  }

  return (
    <form onSubmit={submit} className="space-y-3 border-t border-zinc-200 pt-3">
      <p className="text-sm font-semibold text-ink">Items (prices in naira)</p>
      {draft.items.map((item, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
          <input className={input} aria-label="Description" placeholder="Description" value={item.description}
            onChange={(e) => row("items", i, { description: e.target.value })} />
          <input className={input} aria-label="Quantity" placeholder="Quantity" inputMode="numeric" value={item.quantity}
            onChange={(e) => row("items", i, { quantity: e.target.value })} />
          <input className={input} aria-label="Unit price" placeholder="Unit price ₦" inputMode="decimal" value={item.unitPrice}
            onChange={(e) => row("items", i, { unitPrice: e.target.value })} />
          <button type="button" className={link} onClick={() => remove("items", i)}>Remove</button>
        </div>
      ))}
      <button type="button" className={link}
        onClick={() => set({ items: [...draft.items, { description: "", quantity: "1", unitPrice: "" }] })}>+ Add item</button>

      {draft.charges.map((charge, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[3fr_1fr_auto]">
          <input className={input} aria-label="Charge" placeholder="Charge, e.g. Design fee" value={charge.description}
            onChange={(e) => row("charges", i, { description: e.target.value })} />
          <input className={input} aria-label="Charge amount" placeholder="Amount ₦" inputMode="decimal" value={charge.amount}
            onChange={(e) => row("charges", i, { amount: e.target.value })} />
          <button type="button" className={link} onClick={() => remove("charges", i)}>Remove</button>
        </div>
      ))}
      <button type="button" className={`${link} block`}
        onClick={() => set({ charges: [...draft.charges, { description: "", amount: "" }] })}>+ Add additional charge</button>

      <div className="grid gap-2 sm:grid-cols-2">
        <select className={input} aria-label="Discount type" value={draft.discountType}
          onChange={(e) => set({ discountType: e.target.value as QuoteDraft["discountType"], discountValue: "" })}>
          <option value="none">No discount</option>
          <option value="fixed">Discount in naira</option>
          <option value="percentage">Discount in percent</option>
        </select>
        {draft.discountType !== "none" && (
          <input className={input} aria-label="Discount" inputMode="decimal" value={draft.discountValue}
            placeholder={draft.discountType === "fixed" ? "Amount ₦" : "Percent"}
            onChange={(e) => set({ discountValue: e.target.value })} />
        )}
      </div>

      {delivering && (
        <div className="grid gap-2 sm:grid-cols-3">
          <input className={input} aria-label="Distance in km" placeholder="One-way distance (km)" inputMode="decimal"
            value={draft.distanceKm} onChange={(e) => set({ distanceKm: e.target.value })} />
          <input className={input} aria-label="Override delivery fee" placeholder="Override fee ₦ (optional)" inputMode="decimal"
            value={draft.overrideFee} onChange={(e) => set({ overrideFee: e.target.value })} />
          {draft.overrideFee && (
            <input className={input} aria-label="Override reason" placeholder="Why override?" value={draft.overrideReason}
              onChange={(e) => set({ overrideReason: e.target.value })} />
          )}
        </div>
      )}

      <button type="submit" disabled={busy}
        className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50">
        {last ? "Send revised quotation" : "Send quotation"}
      </button>
    </form>
  );
}
