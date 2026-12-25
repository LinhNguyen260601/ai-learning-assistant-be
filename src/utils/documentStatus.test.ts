import assert from "node:assert/strict";
import test from "node:test";
import { DocumentStatus, FailureReason } from "../types/document.type";
import { withCurrentStatus } from "./documentStatus";

const now = new Date("2026-12-25T10:00:00Z");
const at = (time: string) => new Date(`2026-12-25T${time}:00Z`);
const stuck = {
  status: DocumentStatus.FAILED,
  failureReason: FailureReason.UNREADABLE,
};

test("keeps a document that is still being read", () => {
  const document = {
    status: DocumentStatus.PROCESSING,
    processingStartedAt: at("09:51"),
    uploadDate: at("09:00"),
  };
  assert.deepEqual(withCurrentStatus(document, now), document);
});

test("reports a document as failed after more than 10 minutes", () => {
  const document = {
    status: DocumentStatus.PROCESSING,
    processingStartedAt: at("09:49"),
    uploadDate: at("09:00"),
  };
  assert.deepEqual(withCurrentStatus(document, now), { ...document, ...stuck });
  assert.equal(document.status, DocumentStatus.PROCESSING);
});

test("uses the upload date of documents saved without a start time", () => {
  const document = {
    status: DocumentStatus.PROCESSING,
    uploadDate: at("09:00"),
  };
  assert.deepEqual(withCurrentStatus(document, now), { ...document, ...stuck });
});

test("leaves finished documents alone", () => {
  const ready = {
    status: DocumentStatus.READY,
    processingStartedAt: at("09:00"),
    uploadDate: at("09:00"),
  };
  const noText = {
    ...ready,
    status: DocumentStatus.FAILED,
    failureReason: FailureReason.NO_TEXT,
  };
  assert.deepEqual(withCurrentStatus(ready, now), ready);
  assert.deepEqual(withCurrentStatus(noText, now), noText);
});
