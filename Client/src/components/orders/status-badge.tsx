import { statusLabel } from "@/lib/orders";

// Colour groups: neutral (draft), progress, needs-attention, finished, stopped.
function colourFor(status: string): string {
  if (status === "draft") return "bg-zinc-100 text-zinc-700";
  if (["Completed", "Closed", "Refunded"].includes(status)) return "bg-green-100 text-green-800";
  if (["Cancelled", "Expired", "Quote Rejected"].includes(status)) return "bg-zinc-200 text-zinc-700";
  if (
    [
      "Changes Requested",
      "Rework Required",
      "Admin Review Required",
      "Production Issue",
      "Proof Sent",
      "Quote Sent",
      "Awaiting Payment",
    ].includes(status)
  ) {
    return "bg-yellow-100 text-yellow-900";
  }
  return "bg-blue-100 text-brand-dark";
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${colourFor(status)}`}
    >
      {statusLabel(status)}
    </span>
  );
}