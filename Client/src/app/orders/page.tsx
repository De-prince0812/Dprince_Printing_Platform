"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/session-provider";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { StatusBadge } from "@/components/orders/status-badge";
import { apiRequest, type Pagination } from "@/lib/api";
import {
  ORDER_STATUSES,
  formatDate,
  statusLabel,
  type OrderSummary,
} from "@/lib/orders";

const PAGE_SIZE = 10;

export default function OrdersPage() {
  const router = useRouter();
  const { status: sessionStatus } = useSession();

  // What the visitor chose: which page, which status filter.
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("");

  // What the server answered.
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Logged out? Back to the landing page (a convenience only).
  useEffect(() => {
    if (sessionStatus === "unauthenticated") router.replace("/");
  }, [sessionStatus, router]);

  // Load the list whenever the page or filter changes.
  useEffect(() => {
    if (sessionStatus !== "authenticated") return;

    let cancelled = false; // ignore an answer that arrives after we moved on
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (statusFilter) params.set("status", statusFilter);

    apiRequest<OrderSummary[]>(`/api/orders?${params}`)
      .then((res) => {
        if (cancelled) return;
        setOrders(res.data);
        setPagination(res.pagination ?? null);
        setError("");
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Could not load your orders.");
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sessionStatus, page, statusFilter]);

  function chooseFilter(value: string) {
    setLoading(true);
    setPage(1);
    setStatusFilter(value);
  }

  function goToPage(next: number) {
    setLoading(true);
    setPage(next);
  }

  const totalPages = pagination?.totalPages ?? 1;

  let content;
  if (sessionStatus === "loading" || sessionStatus === "unauthenticated") {
    content = <p className="text-zinc-600">Loading...</p>;
  } else if (error) {
    content = (
      <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
        {error}
      </p>
    );
  } else if (loading) {
    content = <p className="text-zinc-600">Loading your orders...</p>;
  } else if (orders.length === 0) {
    content = (
      <div className="rounded-lg border border-zinc-200 bg-white p-8 text-center">
        <p className="text-zinc-700">
          {statusFilter ? "No orders with that status." : "You have no orders yet."}
        </p>
        {!statusFilter && (
          <Link
            href="/orders/new"
            className="mt-4 inline-block rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Start your first order
          </Link>
        )}
      </div>
    );
  } else {
    content = (
      <>
        <ul className="space-y-3">
          {orders.map((order) => (
            <li key={order.id}>
              <Link
                href={`/orders/${order.id}`}
                className="block rounded-lg border border-zinc-200 bg-white p-4 hover:border-brand"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink">
                    {order.orderNumber ?? "Draft"}
                  </span>
                  <StatusBadge status={order.status} />
                </div>
                <p className="mt-1 text-sm text-zinc-700">
                  {order.itemNames.filter(Boolean).join(", ") || "No items yet"}
                  {order.itemCount > order.itemNames.length &&
                    ` and ${order.itemCount - order.itemNames.length} more`}
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  {order.submittedAt
                    ? `Submitted ${formatDate(order.submittedAt)}`
                    : `Saved ${formatDate(order.updatedAt)}`}
                  {order.fulfillmentMethod &&
                    ` · ${order.fulfillmentMethod === "pickup" ? "Pickup" : "Delivery"}`}
                </p>
              </Link>
            </li>
          ))}
        </ul>

        {totalPages > 1 && (
          <div className="mt-5 flex items-center justify-between">
            <button
              onClick={() => goToPage(page - 1)}
              disabled={page <= 1}
              className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm disabled:opacity-40"
            >
              Previous
            </button>
            <span className="text-sm text-zinc-600">
              Page {page} of {totalPages}
            </span>
            <button
              onClick={() => goToPage(page + 1)}
              disabled={page >= totalPages}
              className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm disabled:opacity-40"
            >
              Next
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <SiteHeader />
      <main className="flex-1 bg-paper">
        <div className="mx-auto max-w-3xl px-4 py-8">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-heading text-3xl font-bold text-ink">My orders</h1>
            <Link
              href="/orders/new"
              className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
            >
              New order
            </Link>
          </div>

          <label className="mb-4 flex items-center gap-2 text-sm text-zinc-700">
            Show
            <select
              value={statusFilter}
              onChange={(e) => chooseFilter(e.target.value)}
              className="rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm"
            >
              <option value="">All orders</option>
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {statusLabel(s)}
                </option>
              ))}
            </select>
          </label>

          {content}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}