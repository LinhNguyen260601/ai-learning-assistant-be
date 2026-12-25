import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { documentRepository } from "../repositories";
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
  const { data } = await documentService.getDocuments(ID);
  assert.equal(data!.documents[0]!.status, DocumentStatus.FAILED);
});
