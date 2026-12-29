// Shapes of the quotation API, and the conversion from what staff type (naira) to kobo.
// The server calculates the real totals.

export type Quote = {
  version: number;
  sentAt: string;
  items: { description: string; quantity: number; unitPrice: number; lineTotal: number }[];
  charges: { description: string; amount: number }[];
  itemsSubtotal: number;
  discount: { type: "none" | "fixed" | "percentage"; value: number; amount: number };
  delivery: { distanceMetres: number; calculatedFee: number; fee: number; overrideReason: string } | null;
  grandTotal: number;
  paymentTerm: string;
  decision: { decision: string; reason: string; at: string } | null;
};

export type QuotationHistory = {
  reference: string;
  status: "pending" | "accepted" | "rejected" | "withdrawn" | "superseded";
  currentVersion: number;
  locked: boolean;
  versions: Quote[];
} | null;

export type QuoteDraft = {
  items: { description: string; quantity: string; unitPrice: string }[];
  charges: { description: string; amount: string }[];
  discountType: "none" | "fixed" | "percentage";
  discountValue: string;
  distanceKm: string;
  overrideFee: string;
  overrideReason: string;
};

export const naira = (kobo: number) =>
  new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" }).format(kobo / 100);

// "5,000.50" -> 500050. Anything unclear becomes NaN, which the server refuses.
export const toKobo = (text: string) => {
  const clean = text.replace(/,/g, "").trim();
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : NaN;
};

const number = (text: string) => (text.trim() === "" ? NaN : Number(text));

export const toPayload = (draft: QuoteDraft, delivering: boolean) => ({
  items: draft.items.map((i) => ({ description: i.description, quantity: number(i.quantity), unitPrice: toKobo(i.unitPrice) })),
  charges: draft.charges.map((c) => ({ description: c.description, amount: toKobo(c.amount) })),
  ...(draft.discountType !== "none" && {
    discount: {
      type: draft.discountType,
      value: draft.discountType === "fixed" ? toKobo(draft.discountValue) : number(draft.discountValue),
    },
  }),
  ...(delivering && {
    delivery: {
      distanceKm: number(draft.distanceKm),
      ...(draft.overrideFee.trim() && { overrideFee: toKobo(draft.overrideFee), overrideReason: draft.overrideReason }),
    },
  }),
});
