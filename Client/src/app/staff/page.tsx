"use client";

import { OrderOverview } from "@/components/dashboard/order-overview";
import { useSession } from "@/components/session-provider";

export default function StaffHomePage() {
  const { user } = useSession();

  if (!user) return <p className="text-zinc-600">Loading...</p>;

  if (user?.roles.includes("secretary")) {
    return (
      <OrderOverview
        cards={[
          { label: "Submitted orders" },
          { label: "New requests", status: "Requested" },
          { label: "Cancelled", status: "Cancelled" },
        ]}
        action={{ href: "/orders/new", label: "New walk-in order" }}
      />
    );
  }

  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm">
      <h1 className="font-heading text-3xl font-bold text-ink">Overview</h1>
      <p className="mt-3 text-sm text-zinc-600">You have no assigned work yet.</p>
    </div>
  );
}
