import { OrderOverview } from "@/components/dashboard/order-overview";

export default function CustomerDashboardPage() {
  return (
    <OrderOverview
      cards={[
        { label: "My orders" },
        { label: "Drafts", status: "draft" },
        { label: "Requested", status: "Requested" },
      ]}
      action={{ href: "/orders/new", label: "Place an order" }}
    />
  );
}
