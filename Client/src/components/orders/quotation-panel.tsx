"use client";

import { useEffect, useState } from "react";

import { useSession } from "@/components/session-provider";
import { QuotationForm } from "@/components/orders/quotation-form";
import { apiRequest, ApiError } from "@/lib/api";
import { formatDateTime, type OrderDetail } from "@/lib/orders";
import { naira, type Quote, type QuotationHistory } from "@/lib/quotations";
import { NOTIFICATIONS_CHANGED } from "@/lib/notification-events";

const primary = "rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50";
const secondary = "rounded-xl border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-ink disabled:opacity-50";
const STAGES = ["Proof Approved", "Quote Sent", "Quote Rejected", "Awaiting Payment"];

function Line({ label, amount, strong }: { label: string; amount: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "font-bold text-ink" : ""}`}>
      <span>{label}</span>
      <span className="whitespace-nowrap">{naira(amount)}</span>
    </div>
  );
}

function QuoteView({ quote }: { quote: Quote }) {
  return (
    <div className="space-y-1 text-sm text-zinc-700">
      {quote.items.map((i, n) => (
        <Line key={n} label={`${i.description} (${i.quantity} × ${naira(i.unitPrice)})`} amount={i.lineTotal} />
      ))}
      {quote.charges.map((c, n) => <Line key={n} label={c.description} amount={c.amount} />)}
      {quote.discount.amount > 0 && <Line label="Discount" amount={-quote.discount.amount} />}
      {quote.delivery && <Line label={`Delivery (${quote.delivery.distanceMetres / 1000} km)`} amount={quote.delivery.fee} />}
      <Line label="Total" amount={quote.grandTotal} strong />
      <p className="text-xs text-zinc-500">{quote.paymentTerm}</p>
    </div>
  );
}

// Hiding a control here is only for convenience. The server decides who may do what.
export function QuotationPanel({ order, onChanged }: { order: OrderDetail; onChanged: () => void }) {
  const { user } = useSession();
  const roles = user?.roles ?? [];
  const staff = roles.includes("secretary") || roles.includes("admin");
  const walkIn = order.customerType === "walk_in";

  const [data, setData] = useState<QuotationHistory>(null);
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState("");
  const [returnReason, setReturnReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (order.status === "draft") return;
    let active = true;
    apiRequest<QuotationHistory>(`/api/orders/${order.id}/quotations`)
      .then((res) => {
        if (!active) return;
        setData(res.data);
        setLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        // 403 and 404 mean this person has no quotation to see here.
        if (!(err instanceof ApiError && (err.status === 403 || err.status === 404))) setMessage("Could not load the quotation.");
      });
    return () => {
      active = false;
    };
  }, [order.id, order.status, reload]);

  async function post(path: string, body: unknown) {
    setBusy(true);
    setMessage("");
    try {
      const res = await apiRequest(`/api/orders/${order.id}/quotations${path}`, { method: "POST", body });
      setMessage(res.message);
      setEditing(false);
      setConfirmed(false);
      setReason("");
      setReturnReason("");
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    } catch (err) {
      // On failure the form stays open, so nothing typed is lost.
      if (err instanceof ApiError) setMessage([err.message, ...(err.details ?? []).map((d) => d.message)].join(" "));
      else setMessage("Something went wrong.");
    } finally {
      setReload((n) => n + 1);
      onChanged();
      setBusy(false);
    }
  }

  const [current, ...earlier] = data?.versions ?? [];
  const canManage = staff && loaded && !data?.locked && STAGES.includes(order.status);
  if (!current && !canManage) return null;

  const pending = data?.status === "pending" && order.status === "Quote Sent";
  const canDecide = pending && (walkIn ? roles.includes("secretary") : roles.includes("customer"));

  return (
    <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4">
      <h2 className="font-heading text-xl font-bold text-ink">Quotation</h2>
      {current && (
        <>
          <p className="text-sm text-zinc-500">
            {data?.reference} · version {current.version} · {data?.status} · sent {formatDateTime(current.sentAt)}
          </p>
          <QuoteView quote={current} />
          {current.decision?.reason && <p className="text-sm text-zinc-700">Reason: {current.decision.reason}</p>}
        </>
      )}
      {data?.locked && <p className="text-sm text-zinc-600">A receipt has been submitted, so this quotation is locked.</p>}

      {canDecide && current && (
        <div className="space-y-2 border-t border-zinc-200 pt-3">
          <label className="flex items-start gap-2 text-sm text-zinc-700">
            <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            {walkIn ? "The customer agreed to the quotation, prices and payment terms."
              : "I have reviewed and agree to the quotation, prices and payment terms."}
          </label>
          <button type="button" className={primary} disabled={busy || !confirmed}
            onClick={() => void post(`/${current.version}/decision`, { decision: "accepted", confirmed: true })}>
            {walkIn ? "Record acceptance" : "Accept quotation"}
          </button>
          <textarea className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" rows={2} maxLength={500}
            aria-label="Reason for rejecting" placeholder={walkIn ? "Reason (optional)" : "Why are you rejecting it?"}
            value={reason} onChange={(e) => setReason(e.target.value)} />
          <button type="button" className={secondary} disabled={busy || (!walkIn && reason.trim().length < 3)}
            onClick={() => void post(`/${current.version}/decision`, { decision: "rejected", reason: reason.trim() })}>
            {walkIn ? "Record rejection" : "Reject quotation"}
          </button>
        </div>
      )}

      {canManage && (
        <div className="space-y-3 border-t border-zinc-200 pt-3">
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} disabled={busy} onClick={() => setEditing(!editing)}>
              {editing ? "Close form" : current ? "Revise quotation" : "Create quotation"}
            </button>
            {pending && (
              <button type="button" className={secondary} disabled={busy}
                onClick={() => { if (window.confirm("Withdraw this quotation?")) void post("/withdraw", {}); }}>
                Withdraw
              </button>
            )}
          </div>
          {editing && <QuotationForm order={order} last={current} busy={busy} onSend={(payload) => void post("", payload)} />}
          <div className="flex flex-wrap gap-2">
            <input className="min-w-0 flex-1 rounded-md border border-zinc-300 px-3 py-2 text-sm" maxLength={500}
              aria-label="Reason for a new proof" placeholder="Size, quantity or material changed? Say why"
              value={returnReason} onChange={(e) => setReturnReason(e.target.value)} />
            <button type="button" className={secondary} disabled={busy || returnReason.trim().length < 3}
              onClick={() => void post("/return-to-design", { reason: returnReason.trim() })}>
              Return to design
            </button>
          </div>
        </div>
      )}

      {earlier.length > 0 && (
        <details className="text-sm text-zinc-700">
          <summary className="cursor-pointer font-semibold text-ink">Earlier versions</summary>
          {earlier.map((quote) => (
            <div key={quote.version} className="mt-3 space-y-1">
              <p className="text-zinc-500">
                Version {quote.version} · {quote.decision?.decision ?? "replaced"} · {formatDateTime(quote.sentAt)}
              </p>
              <QuoteView quote={quote} />
            </div>
          ))}
        </details>
      )}
      {message && <p role="status" className="text-sm text-zinc-700">{message}</p>}
    </section>
  );
}
