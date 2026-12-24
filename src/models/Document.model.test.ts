import assert from "node:assert/strict";
import test from "node:test";
import Document from "./Document.model";

// Mongoose silently drops fields the schema does not name
test("keeps the ids needed to delete a document's files", () => {
  const files = {
    cloudinaryPublicId: "a.pdf",
    thumbnailUrl: "https://cdn/a.jpg",
    thumbnailPublicId: "a-cover",
  };
  const saved = new Document(files).toObject();
  assert.equal(saved.cloudinaryPublicId, files.cloudinaryPublicId);
  assert.equal(saved.thumbnailUrl, files.thumbnailUrl);
  assert.equal(saved.thumbnailPublicId, files.thumbnailPublicId);
});
