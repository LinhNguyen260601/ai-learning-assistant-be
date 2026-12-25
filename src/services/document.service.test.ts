import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { Document } from "../models";
import {
  documentRepository,
  flashcardRepository,
  quizRepository,
} from "../repositories";
import { makePdf } from "../test/makePdf";
import { DocumentStatus, FailureReason, type DocumentEntity } from "../types";

// Set before the import, which creates the SDK client, so no real key is used
process.env.GEMINI_API_KEY = "test";
const { default: documentService } = await import("./document.service");
const { default: documentIndexService } = await import(
  "./documentIndex.service"
);
const { default: documentStorageService } = await import(
  "./documentStorage.service"
);

const ID = "6b2c88071bcfb31b3fcc13cd";

interface Finished {
  id: string;
  startedAt: Date;
  payload: Partial<DocumentEntity>;
}

/** Resolves with what is saved when processing ends */
const waitForFinish = (): Promise<Finished> =>
  new Promise((resolve) => {
    mock.method(documentRepository, "finishProcessing", (async (
      id: string,
      startedAt: Date,
      payload: Partial<DocumentEntity>
    ) => resolve({ id, startedAt, payload })) as never);
  });

const mockIndex = () =>
  mock.method(documentIndexService, "index", (async () => []) as never);

const upload = async (buffer: Buffer) => {
  mock.method(documentStorageService, "store", (async () => ({
    filePath: "https://cdn/a.pdf",
    fileSize: 9,
    cloudinaryPublicId: "a.pdf",
  })) as never);
  const create = mock.method(documentRepository, "createDocument", (async (
    payload: object
  ) => ({ _id: ID, ...payload })) as never);
  const finished = waitForFinish();

  await documentService.uploadDocument(
    ID,
    { title: "Biology" } as DocumentEntity,
    { buffer, originalname: "a.pdf" } as Express.Multer.File
  );
  const created = create.mock.calls[0]!.arguments[0] as DocumentEntity;
  return { created, finished: await finished };
};

beforeEach(() => {
  mock.method(console, "log", () => {});
  mock.method(console, "error", () => {});
});
afterEach(() => mock.restoreAll());

test("a PDF with text becomes ready, in the run that started it", async () => {
  mockIndex();
  const { created, finished } = await upload(makePdf("Cells divide"));
  assert.equal(created.status, DocumentStatus.PROCESSING);
  assert.ok(created.processingStartedAt instanceof Date);
  assert.equal(finished.id, ID);
  assert.equal(finished.startedAt, created.processingStartedAt);
  assert.equal(finished.payload.status, DocumentStatus.READY);
  assert.match(finished.payload.extractedText!, /Cells divide/);
});

test("a PDF without text fails as having no text", async () => {
  const index = mockIndex();
  const { finished } = await upload(makePdf(""));
  assert.equal(finished.payload.status, DocumentStatus.FAILED);
  assert.equal(finished.payload.failureReason, FailureReason.NO_TEXT);
  assert.equal(index.mock.callCount(), 0);
});

test("a damaged PDF fails as unreadable", async () => {
  mockIndex();
  const { finished } = await upload(Buffer.from("not a pdf"));
  assert.equal(finished.payload.status, DocumentStatus.FAILED);
  assert.equal(finished.payload.failureReason, FailureReason.UNREADABLE);
});

test("the list shows a stuck document as failed", async () => {
  mock.method(documentRepository, "findDocumentsByUserId", (async () => [
    {
      _id: ID,
      status: DocumentStatus.PROCESSING,
      processingStartedAt: new Date(Date.now() - 11 * 60 * 1000),
      uploadDate: new Date(),
    },
  ]) as never);
  mock.method(flashcardRepository, "countByDocument", async () => new Map());
  mock.method(quizRepository, "countByDocument", async () => new Map());
  const { data } = await documentService.getDocuments(ID);
  assert.equal(data!.documents[0]!.status, DocumentStatus.FAILED);
});

const retry = async (download: () => Promise<Response>) => {
  const claim = mock.method(documentRepository, "claimForRetry", (async () => ({
    filePath: "https://cdn/a.pdf",
  })) as never);
  const fetchFile = mock.method(globalThis, "fetch", download as never);
  const finished = waitForFinish();
  const response = await documentService.retryDocument(ID, ID);
  return { claim, fetchFile, response, finished: await finished };
};

test("a retry reads the stored PDF again", async () => {
  mockIndex();
  const { claim, fetchFile, response, finished } = await retry(
    async () => new Response(new Uint8Array(makePdf("Cells divide")))
  );
  assert.equal(response.statusCode, 200);
  assert.equal(response.message, "Processing the document again");
  assert.equal(fetchFile.mock.calls[0]!.arguments[0], "https://cdn/a.pdf");
  assert.equal(finished.startedAt, claim.mock.calls[0]!.arguments[2]);
  assert.equal(finished.payload.status, DocumentStatus.READY);
});

test("a retry fails again when the stored PDF cannot be downloaded", async () => {
  const downloads = [
    async () => new Response("gone", { status: 404 }),
    async () => {
      throw new Error("offline");
    },
  ];
  for (const download of downloads) {
    const { response, finished } = await retry(download);
    assert.equal(response.statusCode, 200);
    assert.equal(finished.payload.status, DocumentStatus.FAILED);
    assert.equal(finished.payload.failureReason, FailureReason.UNREADABLE);
    mock.restoreAll();
    mock.method(console, "error", () => {});
  }
});

test("refuses a retry when the document cannot be claimed", async () => {
  mock.method(documentRepository, "claimForRetry", (async () => null) as never);
  const fetchFile = mock.method(globalThis, "fetch", (async () => {
    throw new Error("must not download");
  }) as never);
  const response = await documentService.retryDocument(ID, ID);
  assert.equal(response.statusCode, 404);
  assert.equal(
    response.message,
    "Document not found or cannot be processed again"
  );
  assert.equal(fetchFile.mock.callCount(), 0);
});

test("a result that cannot be saved ends as failed, not stuck", async () => {
  mockIndex();
  const saved: Partial<DocumentEntity>[] = [];
  mock.method(documentRepository, "claimForRetry", (async () => ({
    filePath: "https://cdn/a.pdf",
  })) as never);
  mock.method(
    globalThis,
    "fetch",
    (async () => new Response(new Uint8Array(makePdf("Cells divide")))) as never
  );
  const secondSave = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("saved only once")), 5000);
    mock.method(documentRepository, "finishProcessing", (async (
      _id: string,
      _startedAt: Date,
      payload: Partial<DocumentEntity>
    ) => {
      saved.push(payload);
      if (saved.length === 1) throw new Error("document too large");
      clearTimeout(timer);
      resolve();
    }) as never);
  });

  await documentService.retryDocument(ID, ID);
  await secondSave;
  assert.equal(saved[0]!.status, DocumentStatus.READY);
  assert.deepEqual(saved[1], {
    status: DocumentStatus.FAILED,
    failureReason: FailureReason.UNREADABLE,
  });
});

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
