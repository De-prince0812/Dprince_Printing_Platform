"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "@/components/session-provider";
import { AssignmentPanel } from "@/components/orders/assignment-panel";
import { ProofPanel } from "@/components/orders/proof-panel";
import { QuotationPanel } from "@/components/orders/quotation-panel";
import { homeFor } from "@/lib/home";
import { StatusBadge } from "@/components/orders/status-badge";
import { AttachedFiles } from "@/components/orders/attached-files";
import { apiRequest, ApiError, type ApiProblem } from "@/lib/api";
import { formatDateTime, type OrderDetail } from "@/lib/orders";
import { NOTIFICATIONS_CHANGED } from "@/lib/notification-events";

export function OrderDetailView() {
  const router = useRouter();
  const params = useParams<{ orderId: string }>();
  const orderId = Array.isArray(params.orderId) ? params.orderId[0] : params.orderId;
  const { status: sessionStatus, user } = useSession();

  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0); // bump to reload after an action

  // Action state
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [problems, setProblems] = useState<ApiProblem[]>([]);
  const [showCancel, setShowCancel] = useState(false);
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (sessionStatus === "unauthenticated") router.replace("/");
  }, [sessionStatus, router]);

  // Load (or reload) the order.
  useEffect(() => {
    if (sessionStatus !== "authenticated" || !orderId) return;

    let cancelled = false;
    apiRequest<OrderDetail>(`/api/orders/${orderId}`)
      .then((res) => {
        if (cancelled) return;
        setOrder(res.data);
        setNotFound(false);
        setLoadError("");
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) setNotFound(true);
        else setLoadError(err instanceof Error ? err.message : "Could not load this order.");
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sessionStatus, orderId, reloadKey]);

  // Runs one action, shows any error, and reloads the order on success.
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setActionError("");
    setProblems([]);
    try {
      await work();
    } catch (err) {
      if (err instanceof ApiError) {
        setActionError(err.message);
        setProblems(err.details);
      } else {
        setActionError("Something went wrong. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  const submitOrder = () =>
    run(async () => {
      await apiRequest(`/api/orders/${orderId}/submit`, { method: "POST" });
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
      setReloadKey((k) => k + 1);
    });

  const cancelOrder = () =>
    run(async () => {
      await apiRequest(`/api/orders/${orderId}/cancel`, { method: "POST", body: { reason } });
      setShowCancel(false);
      setReason("");
      setReloadKey((k) => k + 1);
    });

  const orderAgain = () =>
    run(async () => {
      const res = await apiRequest<OrderDetail>(`/api/orders/${orderId}/reorder`, { method: "POST" });
      router.push(`/orders/${res.data.id}`);
    });

  const deleteDraft = () => {
    if (!window.confirm("Delete this draft? This cannot be undone.")) return;
    return run(async () => {
      await apiRequest(`/api/orders/${orderId}`, { method: "DELETE" });
      router.replace("/orders");
    });
  };

  let content;
  if (sessionStatus === "loading" || sessionStatus === "unauthenticated" || loading) {
    content = <p className="text-zinc-600">Loading...</p>;
  } else if (notFound) {
    content = (
      <div className="rounded-lg border border-zinc-200 bg-white p-8 text-center">
        <p className="text-zinc-700">We could not find that order.</p>
        <Link href="/orders" className="mt-4 inline-block text-sm font-semibold text-brand hover:underline">
          Back to my orders
        </Link>
      </div>
    );
  } else if (loadError || !order) {
    content = (
      <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
        {loadError || "Could not load this order."}
      </p>
    );
  } else {
    const isDraft = order.status === "draft";
    const canCancel = order.status === "Requested" && Boolean(user?.roles.some((r) => ["customer", "secretary", "admin"].includes(r))); // the server's workflow table decides for real
    const canReorder = !isDraft && Boolean(user?.roles.includes("customer")) && order.customerType === "registered";
    const isStaffView = !user?.roles.includes("customer");

    content = (
      <div className="space-y-5">
        <Link href={isStaffView ? homeFor(user?.roles) : "/orders"} className="text-sm font-semibold text-brand hover:underline">
          {isStaffView ? "← Dashboard" : "← My orders"}
        </Link>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-heading text-3xl font-bold text-ink">
            {order.orderNumber ?? "Draft order"}
          </h1>
          <StatusBadge status={order.status} />
        </div>

        {actionError && (
          <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            <p>{actionError}</p>
            {problems.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {problems.map((p, i) => (
                  <li key={`${p.field}-${i}`}>{p.message}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-wrap gap-2">
          {isDraft && (
            <>
              <Link
                href={`/orders/${order.id}/edit`}
                className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-ink hover:border-brand"
              >
                Edit draft
              </Link>
              <button
                onClick={submitOrder}
                disabled={busy}
                className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
              >
                Submit order
              </button>
              <button
                onClick={deleteDraft}
                disabled={busy}
                className="rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                Delete draft
              </button>
            </>
          )}
          {canCancel && !showCancel && (
            <button
              onClick={() => setShowCancel(true)}
              disabled={busy}
              className="rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              Cancel order
            </button>
          )}
          {canReorder && (
            <button
              onClick={orderAgain}
              disabled={busy}
              className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-ink hover:border-brand disabled:opacity-50"
            >
              Order again
            </button>
          )}
        </div>

        {showCancel && (
          <div className="rounded-lg border border-zinc-200 bg-white p-4">
            <label className="block text-sm font-semibold text-ink" htmlFor="cancel-reason">
              Why are you cancelling?
            </label>
            <textarea
              id="cancel-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={3}
              className="mt-2 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm"
            />
            <div className="mt-3 flex gap-2">
              <button
                onClick={cancelOrder}
                disabled={busy || !reason.trim()}
                className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                Confirm cancellation
              </button>
              <button
                onClick={() => {
                  setShowCancel(false);
                  setReason("");
                }}
                className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm"
              >
                {isStaffView ? "Keep this order" : "Keep my order"}
              </button>
            </div>
          </div>
        )}

        {isStaffView && (
          <section className="rounded-lg border border-zinc-200 bg-white p-4 text-sm text-zinc-700">
            <h2 className="font-heading text-xl font-bold text-ink">Customer</h2>
            <p className="mt-2 font-semibold text-ink">
              {order.customerName}
              {order.customerType === "walk_in" && <span className="font-normal text-zinc-500"> · Walk-in</span>}
            </p>
            <p>{order.customerPhone}</p>
            {order.customerEmail && <p className="break-all">{order.customerEmail}</p>}
          </section>
        )}

        <AssignmentPanel orderId={order.id} status={order.status} onChanged={() => setReloadKey((k) => k + 1)} />

        <ProofPanel order={order} onChanged={() => setReloadKey((k) => k + 1)} />

        <QuotationPanel order={order} onChanged={() => setReloadKey((k) => k + 1)} />

        {/* Items */}
        <section className="rounded-lg border border-zinc-200 bg-white p-4">
          <h2 className="font-heading text-xl font-bold text-ink">Items</h2>
          {order.items.length === 0 ? (
            <p className="mt-2 text-sm text-zinc-600">No items yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-zinc-100">
              {order.items.map((item) => (
                <li key={item.id} className="py-3">
                  <p className="font-semibold text-ink">
                    {item.name || "Unnamed item"}
                    {item.quantity !== null && (
                      <span className="font-normal text-zinc-600"> × {item.quantity}</span>
                    )}
                  </p>
                  {item.description && <p className="text-sm text-zinc-700">{item.description}</p>}
                  {item.specifications.length > 0 && (
                    <dl className="mt-1 text-sm text-zinc-700">
                      {item.specifications.map((s, i) => (
                        <div key={`${s.key}-${i}`} className="flex gap-2">
                          <dt className="font-medium">{s.key}:</dt>
                          <dd>{s.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <AttachedFiles fileIds={item.files} />
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Delivery */}
        <section className="rounded-lg border border-zinc-200 bg-white p-4">
          <h2 className="font-heading text-xl font-bold text-ink">Pickup or delivery</h2>
          {order.fulfillmentMethod === null && (
            <p className="mt-2 text-sm text-zinc-600">Not chosen yet.</p>
          )}
          {order.fulfillmentMethod === "pickup" && (
            <p className="mt-2 text-sm text-zinc-700">{isStaffView ? "The customer will collect this order." : "You will collect this order from DPrince."}</p>
          )}
          {order.fulfillmentMethod === "delivery" && order.deliveryAddress && (
            <p className="mt-2 text-sm text-zinc-700">
              Deliver to {order.deliveryAddress.street}
              {order.deliveryAddress.landmark && ` (${order.deliveryAddress.landmark})`},{" "}
              {order.deliveryAddress.city}, {order.deliveryAddress.state}.
            </p>
          )}
          {order.customerInstructions && (
            <p className="mt-3 text-sm text-zinc-700">
              <span className="font-medium">{isStaffView ? "Customer’s instructions:" : "Your instructions:"}</span> {order.customerInstructions}
            </p>
          )}
        </section>

        {/* History */}
        <section className="rounded-lg border border-zinc-200 bg-white p-4">
          <h2 className="font-heading text-xl font-bold text-ink">Progress</h2>
          {order.statusHistory.length === 0 ? (
            <p className="mt-2 text-sm text-zinc-600">Nothing yet. This draft has not been submitted.</p>
          ) : (
            <ol className="mt-3 space-y-3">
              {order.statusHistory.map((row) => (
                <li key={row.id} className="text-sm">
                  <p className="text-ink">
                    <span className="font-semibold">{row.toStatus}</span>
                    <span className="text-zinc-500">
                      {" "}
                      · {row.actor.label} · {formatDateTime(row.createdAt)}
                    </span>
                  </p>
                  {row.reason && <p className="text-zinc-700">Reason: {row.reason}</p>}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    );
  }

  return (
    <>
      <main className="flex-1 bg-paper">
        <div className="mx-auto max-w-3xl px-4 py-8">{content}</div>
      </main>
    </>
  );
}