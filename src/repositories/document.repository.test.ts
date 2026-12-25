import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { Document } from "../models";
import { DocumentStatus } from "../types";
import documentRepository from "./document.repository";

const ID = "6b2c88071bcfb31b3fcc13cd";

afterEach(() => mock.restoreAll());

// Looks at what reaches the MongoDB driver, because Mongoose adds the hidden
// chunks.embedding to the projection only when the query runs
test("opens a document without loading its text and chunks", async () => {
  const update = mock.method(Document.collection, "findOneAndUpdate", (async () => ({
    _id: ID,
    title: "Biology",
    thumbnailUrl: "https://cdn/a.jpg",
  })) as never);

  const document = await documentRepository.openDocument(ID, ID);

  const [filter, changes, options] = update.mock.calls[0]!.arguments as any[];
  assert.equal(String(filter._id), ID);
  assert.equal(String(filter.userId), ID);
  assert.ok(changes.$set.lastAccessed instanceof Date);
  // Naming chunks.embedding next to chunks makes MongoDB fail: "Path collision"
  assert.deepEqual(options.projection, { extractedText: 0, chunks: 0 });

  const data = document!.toObject();
  assert.equal(data.thumbnailUrl, "https://cdn/a.jpg");
  assert.equal("extractedText" in data, false);
  assert.equal("chunks" in data, false);
});

test("only the latest run may save how it ended", async () => {
  const update = mock.method(Document.collection, "updateOne", (async () => ({
    acknowledged: true,
  })) as never);
  const startedAt = new Date("2026-12-25T10:00:00Z");

  await documentRepository.finishProcessing(ID, startedAt, {
    status: DocumentStatus.READY,
  });

  const [filter, changes] = update.mock.calls[0]!.arguments as any[];
  assert.equal(String(filter._id), ID);
  assert.deepEqual(filter.processingStartedAt, startedAt);
  assert.equal(changes.$set.status, "ready");
});

test("claims a failed or stuck document for a retry in one step", async () => {
  const update = mock.method(Document.collection, "findOneAndUpdate", (async () => ({
    _id: ID,
    filePath: "https://cdn/a.pdf",
  })) as never);
  const now = new Date("2026-12-25T10:00:00Z");
  const stuckBefore = new Date("2026-12-25T09:50:00Z");

  const claimed = await documentRepository.claimForRetry(ID, ID, now);

  assert.equal(claimed?.filePath, "https://cdn/a.pdf");
  assert.equal(update.mock.callCount(), 1);
  const [filter, changes, options] = update.mock.calls[0]!.arguments as any[];
  assert.equal(String(filter._id), ID);
  assert.equal(String(filter.userId), ID);
  assert.deepEqual(filter.$or, [
    { status: "failed", failureReason: { $ne: "no_text" } },
    { status: "processing", processingStartedAt: { $lt: stuckBefore } },
    {
      status: "processing",
      processingStartedAt: null,
      uploadDate: { $lt: stuckBefore },
    },
  ]);
  assert.equal(changes.$set.status, "processing");
  assert.deepEqual(changes.$set.processingStartedAt, now);
  assert.ok("failureReason" in changes.$unset);
  assert.deepEqual(options.projection, { filePath: 1 });
});

test("knows whether a document belongs to a user", async () => {
  const USER = "6b2c88071bcfb31b3fcc13ce";
  for (const found of [{ _id: ID }, null]) {
    const findOne = mock.method(
      Document.collection,
      "findOne",
      (async () => found) as never
    );

    assert.equal(await documentRepository.isOwnedBy(ID, USER), Boolean(found));

    const [filter] = findOne.mock.calls[0]!.arguments as any[];
    assert.equal(String(filter._id), ID);
    assert.equal(String(filter.userId), USER);
    mock.restoreAll();
  }
});
