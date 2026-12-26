import { Suspense } from "react";
import { notFound } from "next/navigation";

import { OrderForm } from "@/components/orders/order-form";

// The shape of a MongoDB id: exactly 24 hexadecimal characters.
const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

type EditOrderPageProps = {
  params: Promise<{
    orderId: string;
  }>;
};

function EditOrderLoading() {
  return (
    <main className="flex min-h-[50vh] items-center justify-center bg-slate-50 px-4">
      <p className="text-sm text-slate-600">Loading order editor...</p>
    </main>
  );
}

async function EditOrderContent({ params }: EditOrderPageProps) {
  const { orderId } = await params;

  // Stops here for "new" or any other non-id, so the form never loads.
  if (!OBJECT_ID_PATTERN.test(orderId)) notFound();

  return <OrderForm orderId={orderId} />;
}

export default function EditOrderPage({ params }: EditOrderPageProps) {
  return (
    <Suspense fallback={<EditOrderLoading />}>
      <EditOrderContent params={params} />
    </Suspense>
  );
}