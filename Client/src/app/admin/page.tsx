"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { useSession } from "@/components/session-provider";
import { StatusBadge } from "@/components/orders/status-badge";
import { apiRequest } from "@/lib/api";
import { formatDateTime, type OrderDetail } from "@/lib/orders";

type Row = {
  id: string;
  orderNumber: string | null;
  status: OrderDetail["status"];
  customerName?: string;
  submittedAt?: string | null;
};

type Overview = {
  total: number;
  requested: number;
  cancelled: number;
  activeStaff: number;
  recent: Row[];
};

export default function AdminOverviewPage() {
  const { user } = useSession();
  const isAdmin = user?.roles.includes("admin") ?? false;
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;

    Promise.all([
      apiRequest<Row[]>("/api/orders?limit=5"),
      apiRequest<Row[]>("/api/orders?limit=1&status=Requested"),
      apiRequest<Row[]>("/api/orders?limit=1&status=Cancelled"),
      apiRequest<{ isActive: boolean }[]>("/api/admin/staff"),
    ])
      .then(([recent, requested, cancelled, staff]) => {
        if (!active) return;
        setData({
          total: recent.pagination?.total ?? 0,
          requested: requested.pagination?.total ?? 0,
          cancelled: cancelled.pagination?.total ?? 0,
          activeStaff: staff.data.filter((person) => person.isActive).length,
          recent: recent.data,
        });
        setError("");
      })
      .catch((loadError) => {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : "Could not load.");
        }
      });

    return () => {
      active = false;
    };
  }, [isAdmin]);

  const cards = [
    { label: "Submitted orders", value: data?.total },
    { label: "New requests", value: data?.requested },
    { label: "Cancelled orders", value: data?.cancelled },
    { label: "Active staff", value: data?.activeStaff },
  ];

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-3xl font-bold text-ink">Overview</h1>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="rounded-2xl bg-white p-4 shadow-sm">
            <p className="text-sm text-zinc-600">{card.label}</p>
            <p className="mt-3 text-3xl font-bold text-navy">{card.value ?? "—"}</p>
            <div className="mt-3 h-1 w-10 rounded-full bg-accent" />
          </div>
        ))}
      </div>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="text-lg font-semibold text-ink">Recent orders</h2>

        {data && data.recent.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-600">No orders yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[32rem] text-left text-sm">
              <thead className="bg-paper text-zinc-600">
                <tr>
                  <th className="p-3 font-medium">Order</th>
                  <th className="p-3 font-medium">Submitted</th>
                  <th className="p-3 font-medium">Customer</th>
                  <th className="p-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {data?.recent.map((order) => (
                  <tr key={order.id}>
                    <td className="p-3">
                      <Link href={`/orders/${order.id}`} className="font-semibold text-brand hover:underline">
                        {order.orderNumber}
                      </Link>
                    </td>
                    <td className="p-3">
                      {order.submittedAt ? formatDateTime(order.submittedAt) : "—"}
                    </td>
                    <td className="p-3">{order.customerName ?? "—"}</td>
                    <td className="p-3">
                      <StatusBadge status={order.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}