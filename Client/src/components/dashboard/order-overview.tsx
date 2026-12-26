"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { StatusBadge } from "@/components/orders/status-badge";
import { apiRequest } from "@/lib/api";
import type { OrderDetail } from "@/lib/orders";

type Row = { id: string; orderNumber: string | null; status: OrderDetail["status"] };
type Card = { label: string; status?: string };

export function OrderOverview({
  cards,
  action,
}: {
  cards: Card[];
  action: { href: string; label: string };
}) {
  const [counts, setCounts] = useState<number[]>([]);
  const [recent, setRecent] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const key = JSON.stringify(cards);

  useEffect(() => {
    let active = true;
    const list: Card[] = JSON.parse(key);
    const counting = list.map((card) =>
      apiRequest<Row[]>(`/api/orders?limit=1${card.status ? `&status=${card.status}` : ""}`)
    );

    Promise.all([apiRequest<Row[]>("/api/orders?limit=5"), ...counting])
      .then(([latest, ...results]) => {
        if (!active) return;
        setRecent(latest.data);
        setCounts(results.map((result) => result.pagination?.total ?? 0));
        setError("");
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Could not load.");
      });

    return () => {
      active = false;
    };
  }, [key]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-3xl font-bold text-ink">Overview</h1>
        <Link href={action.href} className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark">
          {action.label}
        </Link>
      </div>

      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="grid gap-3 sm:grid-cols-3">
        {cards.map((card, index) => (
          <div key={card.label} className="rounded-2xl bg-white p-4 shadow-sm">
            <p className="text-sm text-zinc-600">{card.label}</p>
            <p className="mt-3 text-3xl font-bold text-navy">{counts[index] ?? "—"}</p>
            <div className="mt-3 h-1 w-10 rounded-full bg-accent" />
          </div>
        ))}
      </div>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="text-lg font-semibold text-ink">Recent orders</h2>
        {recent?.length === 0 && <p className="mt-3 text-sm text-zinc-600">No orders yet.</p>}
        <ul className="mt-2 divide-y divide-zinc-100">
          {recent?.map((order) => (
            <li key={order.id} className="flex items-center justify-between gap-3 py-3">
              <Link href={`/orders/${order.id}`} className="text-sm font-semibold text-brand hover:underline">
                {order.orderNumber ?? "Draft order"}
              </Link>
              <StatusBadge status={order.status} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
