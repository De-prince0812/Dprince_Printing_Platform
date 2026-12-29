import test from "node:test";
import assert from "node:assert/strict";
import { priceQuotation } from "../services/quotation-pricing.service.js";
import { PAYMENT_TERM } from "../quotation.constants.js";

const items = [
  { description: "Banner", quantity: 2, unitPrice: 500000 },
  { description: "Flyers", quantity: 100, unitPrice: 5000 },
];
const price = (extra = {}, fulfillmentMethod = "pickup") => priceQuotation({ items, ...extra }, { fulfillmentMethod });
const refused = (extra, method) => assert.throws(() => price(extra, method), { code: "QUOTATION_INVALID" });

test("adds lines and charges, and ignores totals sent by the client", () => {
  const result = price({ charges: [{ description: "Design fee", amount: 200000 }], grandTotal: 1 });
  assert.deepEqual(result.items.map((i) => i.lineTotal), [1000000, 500000]);
  assert.equal(result.itemsSubtotal, 1500000);
  assert.equal(result.grandTotal, 1700000);
  assert.equal(result.paymentTerm, PAYMENT_TERM);
});

test("applies fixed and percentage discounts, but never more than the subtotal", () => {
  assert.equal(price({ discount: { type: "fixed", value: 100000 } }).grandTotal, 1400000);
  assert.equal(price({ discount: { type: "percentage", value: 12.5 } }).discount.amount, 187500);
  refused({ discount: { type: "fixed", value: 1500001 } });
  refused({ discount: { type: "percentage", value: 101 } });
});

test("charges ₦200 per km for delivery, and an override needs a reason", () => {
  assert.equal(price({ delivery: { distanceKm: 12.6 } }, "delivery").delivery.fee, 252000);
  const changed = price({ delivery: { distanceKm: 12.6, overrideFee: 200000, overrideReason: "Agreed price" } }, "delivery");
  assert.equal(changed.grandTotal, 1700000);
  assert.equal(changed.delivery.calculatedFee, 252000);
  refused({ delivery: { distanceKm: 12.6, overrideFee: 0 } }, "delivery");
  refused({}, "delivery");
  refused({ delivery: { distanceKm: 3 } }, "pickup");
});

test("refuses bad values", () => {
  for (const bad of [{ quantity: 0 }, { quantity: 1.5 }, { unitPrice: -1 }, { unitPrice: 10.5 }, { description: " " }]) {
    refused({ items: [{ ...items[0], ...bad }] });
  }
  refused({ items: [] });
  refused({ items: [{ ...items[0], unitPrice: 0 }] }); // the total must be above zero
});
