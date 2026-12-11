import { Suspense } from "react";
import { OrderDetailView } from "@/components/orders/order-detail";

// This file is a server component. It only wraps the real page in
// <Suspense>, so Next.js can prepare the page shell now and stream the
// order id (read from the URL with useParams) in at request time.
export default function OrderDetailPage() {
  return (
    <Suspense fallback={<p className="p-8 text-zinc-600">Loading...</p>}>
      <OrderDetailView />
    </Suspense>
  );
}