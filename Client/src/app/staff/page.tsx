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
    <OrderOverview
      cards={[
        { label: "Assigned to me" },
        { label: "To start", status: "Requested" },
        { label: "In design", status: "In Design" },
      ]}
      action={{ href: "/notifications", label: "Notifications" }}
    />
  );
}
