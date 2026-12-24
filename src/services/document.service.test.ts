import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { Document } from "../models";
import {
  documentRepository,
  flashcardRepository,
  quizRepository,
} from "../repositories";
import documentService from "./document.service";

afterEach(() => mock.restoreAll());

test("adds the number of flashcard sets and quizzes to each document", async () => {
  mock.method(documentRepository, "findDocumentsByUserId", (async () => [
    { _id: "a", title: "Biology" },
    { _id: "b", title: "History" },
  ]) as never);
  mock.method(flashcardRepository, "countByDocument", async () => new Map([["a", 2]]));
  // "deleted" stands for a quiz whose document is gone
  mock.method(quizRepository, "countByDocument", async () =>
    new Map([["b", 3], ["deleted", 1]])
  );

  const { data } = await documentService.getDocuments("user");

  assert.deepEqual(data, {
    documents: [
      { _id: "a", title: "Biology", flashcardCount: 2, quizCount: 0 },
      { _id: "b", title: "History", flashcardCount: 0, quizCount: 3 },
    ],
    count: 2,
  });
});

// Looks at what reaches the MongoDB driver, because Mongoose adds the hidden
// chunks.embedding to the projection only when the query runs
test("lists documents without loading their text and chunks", async () => {
  const find = mock.method(Document.collection, "find", (() => ({
    toArray: async () => [],
  })) as never);

  await documentRepository.findDocumentsByUserId("6b2c88071bcfb31b3fcc13cd");

  const [, options] = find.mock.calls[0]!.arguments as any[];
  // Naming chunks.embedding next to chunks makes MongoDB fail: "Path collision"
  assert.deepEqual(options.projection, { extractedText: 0, chunks: 0 });
  assert.deepEqual({ ...options.sort }, { uploadDate: -1 });
});
