import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import Quotation from "../models/quotation.model.js";
import QuotationVersion from "../models/quotation-version.model.js";
import QuotationDecision from "../models/quotation-decision.model.js";
import { priceQuotation } from "../services/quotation-pricing.service.js";
import { connectTestDatabase, buildIndexes, dropTestDatabase } from "../../../tests/database-for-tests.js";
import { newId } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(Quotation, QuotationVersion, QuotationDecision);
});
after(async () => {
  await dropTestDatabase();
});

const header = () =>
  Quotation.create({ businessId: newId(), orderId: newId(), reference: "QT-DPR-2026-000001", currentVersion: 1 });

test("a sent version cannot be edited, deleted or duplicated", async () => {
  const quotation = await header();
  const data = {
    businessId: quotation.businessId, orderId: quotation.orderId, quotationId: quotation._id,
    version: 1, proofFileId: newId(), proofVersion: 1, createdBy: newId(),
    ...priceQuotation({ items: [{ description: "Banner", quantity: 1, unitPrice: 100 }] }, { fulfillmentMethod: "pickup" }),
  };
  const version = await QuotationVersion.create(data);
  await assert.rejects(QuotationVersion.updateOne({ _id: version._id }, { grandTotal: 1 }));
  await assert.rejects(QuotationVersion.deleteOne({ _id: version._id }));
  version.grandTotal = 1;
  await assert.rejects(version.save());
  await assert.rejects(QuotationVersion.create(data), { code: 11000 });
});

test("a stale copy of a quotation cannot overwrite a newer one", async () => {
  const first = await header();
  const stale = await Quotation.findById(first._id);
  first.receiptSubmittedAt = new Date();
  await first.save();
  stale.currentVersion = 2;
  await assert.rejects(stale.save(), { name: "VersionError" });
});
