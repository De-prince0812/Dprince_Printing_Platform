"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { useSession } from "@/components/session-provider";
import { StatusBadge } from "@/components/orders/status-badge";
import { apiRequest, type Pagination } from "@/lib/api";
import { ORDER_STATUSES, type OrderDetail } from "@/lib/orders";

type Row = {
  id: string;
  orderNumber: string | null;
  status: OrderDetail["status"];
  customerName?: string;
};

const button = "rounded-xl border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-ink disabled:opacity-50";

export default function AllOrdersPage() {
  const { user } = useSession();
  const allowed = Boolean(user?.roles.some((r) => r === "secretary" || r === "admin"));
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [pages, setPages] = useState<Pagination | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    const query = `page=${page}&limit=20${status ? `&status=${encodeURIComponent(status)}` : ""}`;
    apiRequest<Row[]>(`/api/orders?${query}`)
      .then((res) => {
        if (!active) return;
        setRows(res.data);
        setPages(res.pagination ?? null);
        setError("");
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Could not load orders.");
      });
    return () => {
      active = false;
    };
  }, [allowed, status, page]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-3xl font-bold text-ink">All orders</h1>
        <select aria-label="Filter by status" value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); setRows(null); }}
          className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm">
          <option value="">All statuses</option>
          {ORDER_STATUSES.filter((s) => s !== "draft").map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        {rows === null && !error && <p className="text-sm text-zinc-600">Loading...</p>}
        {rows?.length === 0 && <p className="text-sm text-zinc-600">No orders found.</p>}
        <ul className="divide-y divide-zinc-100">
          {rows?.map((order) => (
            <li key={order.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div>
                <Link href={`/orders/${order.id}`} className="font-semibold text-brand hover:underline">
                  {order.orderNumber}
                </Link>
                {order.customerName && <p className="text-zinc-600">{order.customerName}</p>}
              </div>
              <StatusBadge status={order.status} />
            </li>
          ))}
        </ul>
      </section>

      {pages && pages.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-zinc-600">
          <button type="button" className={button} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages.totalPages}</span>
          <button type="button" className={button} disabled={page >= pages.totalPages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}
