import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { Document } from "../models";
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
