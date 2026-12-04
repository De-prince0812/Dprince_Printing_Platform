import "dotenv/config";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";

import File from "../models/file.model.js";
import FileDeletion from "../models/file-deletion.model.js";
import AuditLog from "../../audit/models/auditLog.model.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import {
  requestFileDeletion,
  retryFileDeletion,
  DeletionError,
} from "../services/file-deletion.service.js";

const { ObjectId } = mongoose.Types;
const REASON = "Retention period ended; approved for permanent deletion.";
const SECRET_NAME = "TEST-secret-customer-name.pdf";
const daysFromNow = (days) => new Date(Date.now() + days * 86_400_000);

const businessId = new ObjectId();
const actor = { id: new ObjectId(), roles: ["admin"], businessId };

// ---------- helpers ----------

const makeFile = (overrides = {}) =>
  File.create({
    businessId,
    ownerId: new ObjectId(),
    uploadedBy: new ObjectId(),
    category: "customer_upload",
    originalFilename: SECRET_NAME,
    fileFormat: "pdf",
    mimeType: "application/pdf",
    sizeBytes: 100,
    storagePublicId: `test/${randomUUID()}.pdf`,
    resourceType: "raw",
    deliveryType: "authenticated",
    retentionEligibleAt: daysFromNow(-1),
    deletionStatus: "eligible",
    ...overrides,
  });

// A stand-in for Cloudinary that records every call.
const recorder = (behaviour = "ok") => {
  const calls = [];
  const destroy = async (storage) => {
    calls.push({
      publicId: storage.publicId,
      resourceType: storage.resourceType,
      deliveryType: storage.deliveryType,
    });
    if (typeof behaviour === "function") return behaviour();
    if (behaviour === "fail") throw new Error("Simulated storage outage");
    return behaviour;
  };
  return { calls, destroy };
};

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const waitFor = async (check, timeoutMs = 5000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await wait(25);
  }
  throw new Error("Timed out waiting for a condition.");
};

const approve = (file, destroy, who = actor, reason = REASON) =>
  requestFileDeletion({
    actor: who,
    fileId: String(file._id),
    reason,
    destroyAsset: destroy,
  });

const refused = (promise, status) =>
  assert.rejects(
    promise,
    (error) => error instanceof DeletionError && error.status === status
  );

const auditCount = (action, file) =>
  AuditLog.countDocuments({ action, targetId: file._id });

const recordOf = (file) => FileDeletion.findOne({ fileId: file._id });

// ---------- test database ----------

before(async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set. Run npm test from the server folder.");

  const dbName = `dprince_test_${randomUUID().slice(0, 8)}`;
    try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 8000 });
  } catch (error) {
    throw new Error(
      "DATABASE UNREACHABLE: the deletion tests did NOT run. Check your internet connection and the Atlas Network Access list. (" +
        error.message.slice(0, 120) +
        ")"
    );
  }

  // Safety guard: never run against a real database.
  if (!mongoose.connection.name.startsWith("dprince_test_")) {
    throw new Error("Refusing to run: not connected to a test database.");
  }

  for (const model of [File, FileDeletion, AuditLog]) {
    await model.createCollection();
    await model.init();
  }
});

after(async () => {
  if (mongoose.connection.name?.startsWith("dprince_test_")) {
    await mongoose.connection.dropDatabase();
  }
  await mongoose.disconnect();
});

// ---------- tests ----------

describe("approving a deletion", () => {
  it("deletes an eligible file, keeps a tombstone and records the history", async () => {
    const file = await makeFile();
    const { calls, destroy } = recorder("ok");

    const result = await approve(file, destroy);

    assert.equal(result.state, "deleted");
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      publicId: file.storagePublicId,
      resourceType: "raw",
      deliveryType: "authenticated",
    });

    const record = await recordOf(file);
    assert.equal(record.status, "deleted");
    assert.equal(record.attempts, 1);
    assert.equal(record.reason, REASON);
    assert.equal(record.snapshot.category, "customer_upload");
    assert.equal(String(record.approvedBy), String(actor.id));
    assert.ok(record.deletedAt);

    const tombstone = await File.findById(file._id);
    assert.ok(tombstone, "the file record must still exist");
    assert.equal(tombstone.deletionStatus, "deleted");
    assert.ok(tombstone.deletedAt);
    assert.equal(tombstone.deletionReason, REASON);
  });

  it("requires a written reason", async () => {
    const file = await makeFile();
    const { calls, destroy } = recorder("ok");

    await refused(approve(file, destroy, actor, null), 400);
    await refused(approve(file, destroy, actor, "too short"), 400);
    await refused(approve(file, destroy, actor, "x".repeat(501)), 400);

    assert.equal(calls.length, 0);
    assert.equal(await recordOf(file), null);
  });

  it("refuses a file that was never marked eligible, even if its date has passed", async () => {
    const file = await makeFile({ deletionStatus: "not_eligible" });
    const { calls, destroy } = recorder("ok");

    await refused(approve(file, destroy), 409);

    assert.equal(calls.length, 0);
    assert.equal(await recordOf(file), null);
  });

  it("refuses a file whose retention date is in the future", async () => {
    const file = await makeFile({ retentionEligibleAt: daysFromNow(30) });
    const { calls, destroy } = recorder("ok");

    await refused(approve(file, destroy), 409);

    assert.equal(calls.length, 0);
    assert.equal(await recordOf(file), null);
  });

  it("refuses saved artwork (flag)", async () => {
    const file = await makeFile({ isSavedArtwork: true, deletionStatus: "not_eligible" });
    await refused(approve(file, recorder().destroy), 409);
    assert.equal(await recordOf(file), null);
  });

  it("refuses the saved_artwork category", async () => {
    const file = await makeFile({ category: "saved_artwork" });
    await refused(approve(file, recorder().destroy), 409);
    assert.equal(await recordOf(file), null);
  });

  it("refuses transfer receipts", async () => {
    const file = await makeFile({ category: "transfer_receipt" });
    await refused(approve(file, recorder().destroy), 409);
    assert.equal(await recordOf(file), null);
  });

  it("refuses chat attachments", async () => {
    const file = await makeFile({ category: "chat_attachment" });
    await refused(approve(file, recorder().destroy), 409);
    assert.equal(await recordOf(file), null);
  });

  it("refuses a file that belongs to another business", async () => {
    const file = await makeFile();
    const stranger = { id: new ObjectId(), roles: ["admin"], businessId: new ObjectId() };
    const { calls, destroy } = recorder("ok");

    await refused(approve(file, destroy, stranger), 404);

    assert.equal(calls.length, 0);
  });

  it("refuses an invalid file id", async () => {
    await refused(
      requestFileDeletion({ actor, fileId: "123", reason: REASON, destroyAsset: recorder().destroy }),
      404
    );
  });

  it("refuses a second approval for the same file", async () => {
    const file = await makeFile();
    const { calls, destroy } = recorder("ok");

    await approve(file, destroy);
    await refused(approve(file, destroy), 409);

    assert.equal(calls.length, 1);
    assert.equal(await FileDeletion.countDocuments({ fileId: file._id }), 1);
  });
});

describe("protecting the approval history", () => {
  let record;

  before(async () => {
    const file = await makeFile();
    await approve(file, recorder("ok").destroy);
    record = await recordOf(file);
  });

  it("does not allow the reason to be changed", async () => {
    await assert.rejects(
      FileDeletion.updateOne({ _id: record._id }, { reason: "rewritten history" }),
      /approval history/
    );
    await assert.rejects(
      FileDeletion.updateOne({ _id: record._id }, { $set: { approvedBy: new ObjectId() } }),
      /approval history/
    );
  });

  it("does not allow $rename in either direction", async () => {
    // From a protected field onto a progress field.
    await assert.rejects(
      FileDeletion.updateOne({ _id: record._id }, { $rename: { reason: "lastError" } }),
      /not allowed|approval history/
    );
    // From a progress field onto a protected field.
    await assert.rejects(
      FileDeletion.updateOne({ _id: record._id }, { $rename: { lastError: "reason" } }),
      /not allowed|approval history/
    );
  });

  it("does not allow protected fields to be removed or reached through paths", async () => {
    await assert.rejects(
      FileDeletion.updateOne({ _id: record._id }, { $unset: { snapshot: 1 } }),
      /approval history/
    );
    await assert.rejects(
      FileDeletion.updateOne({ _id: record._id }, { $set: { "snapshot.category": "design" } }),
      /approval history/
    );
  });

  it("does not allow pipeline updates", async () => {
        // Mongoose refuses pipeline updates by throwing at once,
    // so the call is wrapped to catch it.
    await assert.rejects(async () =>
      FileDeletion.updateOne({ _id: record._id }, [{ $set: { reason: "rewritten history" } }])
    );

    // If someone ever enables pipeline updates, our own guard must still refuse.
    await assert.rejects(
      FileDeletion.updateOne(
        { _id: record._id },
        [{ $set: { reason: "rewritten history" } }],
        { updatePipeline: true }
      ),
      /Pipeline updates are not allowed/
    );
  });

  it("ignores a changed protected field when a loaded record is saved", async () => {
    const loaded = await FileDeletion.findById(record._id);
    loaded.reason = "A different reason entirely";
    await loaded.save();

    assert.equal((await FileDeletion.findById(record._id)).reason, REASON);
  });

  it("does not allow removal or replacement", async () => {
    await assert.rejects(FileDeletion.deleteMany({ _id: record._id }), /cannot be removed/);
    await assert.rejects(FileDeletion.findById(record._id).then((doc) => doc.deleteOne()), /cannot be removed/);
    await assert.rejects(
      FileDeletion.replaceOne({ _id: record._id }, { reason: "replaced" }),
      /cannot be removed or replaced/
    );
  });

  it("still allows the progress fields to change", async () => {
    await FileDeletion.updateOne(
      { _id: new ObjectId() }, // matches nothing: only the guard is being tested
      { $set: { status: "failed", lastError: "x", attemptId: "y" }, $inc: { attempts: 1 } }
    );
  });
});

describe("storage failure and retry", () => {
  it("keeps the approval when storage fails, and trims long error text", async () => {
    const file = await makeFile();
    const longError = "S".repeat(1000);
    const { destroy } = recorder(() => {
      throw new Error(longError);
    });

    const result = await approve(file, destroy);

    assert.equal(result.state, "failed");

    const record = await recordOf(file);
    assert.equal(record.status, "failed");
    assert.equal(record.attempts, 1);
    assert.ok(record.lastError.length <= 300);
    assert.equal(record.reason, REASON);

    assert.equal((await File.findById(file._id)).deletionStatus, "approved");
    assert.equal(await auditCount(AUDIT_ACTIONS.FILE_DELETION_APPROVED, file), 1);
    assert.equal(await auditCount(AUDIT_ACTIONS.FILE_DELETION_FAILED, file), 1);
    assert.equal(await auditCount(AUDIT_ACTIONS.FILE_DELETED, file), 0);
  });

  it("completes on retry using the same record", async () => {
    const file = await makeFile();
    await approve(file, recorder("fail").destroy);

    const { calls, destroy } = recorder("ok");
    const result = await retryFileDeletion({
      actor,
      fileId: String(file._id),
      destroyAsset: destroy,
    });

    assert.equal(result.state, "deleted");
    assert.equal(calls.length, 1);

    const record = await recordOf(file);
    assert.equal(record.status, "deleted");
    assert.equal(record.attempts, 2);
    assert.equal(await FileDeletion.countDocuments({ fileId: file._id }), 1);
    assert.equal(await auditCount(AUDIT_ACTIONS.FILE_DELETION_APPROVED, file), 1);
    assert.equal(await auditCount(AUDIT_ACTIONS.FILE_DELETED, file), 1);
    assert.equal((await File.findById(file._id)).deletionStatus, "deleted");
  });

  it("refuses retries that make no sense", async () => {
    const file = await makeFile();
    await approve(file, recorder("ok").destroy);

    await refused(retryFileDeletion({ actor, fileId: String(file._id), destroyAsset: recorder().destroy }), 409);
    await refused(retryFileDeletion({ actor, fileId: String(new ObjectId()), destroyAsset: recorder().destroy }), 404);

    const other = { id: new ObjectId(), roles: ["admin"], businessId: new ObjectId() };
    await refused(retryFileDeletion({ actor: other, fileId: String(file._id), destroyAsset: recorder().destroy }), 404);
  });

  it("treats 'not found' from storage as success", async () => {
    const file = await makeFile();
    const result = await approve(file, recorder("not found").destroy);

    assert.equal(result.state, "deleted");
    assert.equal((await recordOf(file)).status, "deleted");
  });

  it("treats an unexpected storage answer as a failure", async () => {
    const file = await makeFile();
    const result = await approve(file, recorder("something odd").destroy);

    assert.equal(result.state, "failed");
    assert.equal((await File.findById(file._id)).deletionStatus, "approved");
  });
});

describe("simultaneous and stale attempts", () => {
  it("lets only one of two simultaneous approvals through", async () => {
    const file = await makeFile();
    const { calls, destroy } = recorder("ok");

    const settled = await Promise.allSettled([approve(file, destroy), approve(file, destroy)]);

    const fulfilled = settled.filter((s) => s.status === "fulfilled");
    const rejected = settled.filter((s) => s.status === "rejected");

    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(rejected[0].reason.status === 409 || rejected[0].reason.code === 11000);
    assert.equal(calls.length, 1);
    assert.equal(await FileDeletion.countDocuments({ fileId: file._id }), 1);
  });

  it("calls storage only once for two simultaneous retries", async () => {
    const file = await makeFile();
    await approve(file, recorder("fail").destroy);

    const { calls, destroy } = recorder(async () => {
      await wait(250);
      return "ok";
    });
    const retry = () =>
      retryFileDeletion({ actor, fileId: String(file._id), destroyAsset: destroy });

    const results = await Promise.all([retry(), retry()]);
    const states = results.map((r) => r.state).sort();

    assert.equal(calls.length, 1);
    assert.deepEqual(states, ["deleted", "in_progress"]);

    const record = await recordOf(file);
    assert.equal(record.status, "deleted");
    assert.equal(record.attempts, 2);
  });

  it("does not let an old attempt that fails late overwrite a newer retry", async () => {
    const file = await makeFile();
    const gate = deferred();
    const oldAttempt = approve(file, async () => gate.promise);

    await waitFor(async () => (await recordOf(file))?.status === "deleting");
    // Make the first attempt look abandoned (10+ minutes old).
    await FileDeletion.collection.updateOne(
      { fileId: file._id },
      { $set: { lastAttemptAt: new Date(Date.now() - 20 * 60 * 1000) } }
    );

    const newer = await retryFileDeletion({
      actor,
      fileId: String(file._id),
      destroyAsset: recorder("ok").destroy,
    });
    assert.equal(newer.state, "deleted");

    gate.reject(new Error("late failure from the old attempt"));
    const old = await oldAttempt;

    assert.equal(old.state, "in_progress");
    const record = await recordOf(file);
    assert.equal(record.status, "deleted");
    assert.equal(record.attempts, 2);
    assert.equal(await auditCount(AUDIT_ACTIONS.FILE_DELETION_FAILED, file), 0);
    assert.equal(await auditCount(AUDIT_ACTIONS.FILE_DELETED, file), 1);
  });

  it("does not let an old attempt that succeeds late record a second deletion", async () => {
    const file = await makeFile();
    const gate = deferred();
    const oldAttempt = approve(file, async () => gate.promise);

    await waitFor(async () => (await recordOf(file))?.status === "deleting");
    await FileDeletion.collection.updateOne(
      { fileId: file._id },
      { $set: { lastAttemptAt: new Date(Date.now() - 20 * 60 * 1000) } }
    );

    await retryFileDeletion({
      actor,
      fileId: String(file._id),
      destroyAsset: recorder("ok").destroy,
    });

    gate.resolve("ok");
    const old = await oldAttempt;

    assert.equal(old.state, "in_progress");
    assert.equal(await auditCount(AUDIT_ACTIONS.FILE_DELETED, file), 1);
    assert.equal((await recordOf(file)).attempts, 2);
  });
});

describe("audit history", () => {
  it("records who, what kind of file and why, but never the file name", async () => {
    const file = await makeFile();
    await approve(file, recorder("ok").destroy);

    const entries = await AuditLog.find({ targetId: file._id }).lean();
    const actions = entries.map((entry) => entry.action).sort();

    assert.deepEqual(actions, [
      AUDIT_ACTIONS.FILE_DELETED,
      AUDIT_ACTIONS.FILE_DELETION_APPROVED,
    ].sort());

    const approved = entries.find((e) => e.action === AUDIT_ACTIONS.FILE_DELETION_APPROVED);
    assert.equal(approved.changes.category, "customer_upload");
    assert.equal(approved.changes.format, "pdf");
    assert.equal(approved.reason, REASON);
    assert.ok(entries.every((e) => e.actorRoles.includes("admin")));
    assert.ok(entries.every((e) => e.targetType === "File"));
    assert.ok(!JSON.stringify(entries).includes(SECRET_NAME));
  });
});