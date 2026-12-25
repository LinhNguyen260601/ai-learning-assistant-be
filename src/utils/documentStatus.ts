import { DocumentStatus, FailureReason } from "../types/document.type";

/** Reading a PDF takes seconds. After this long, a restart must have ended it. */
export const STUCK_AFTER_MS = 10 * 60 * 1000;

interface StatusFields {
  status: `${DocumentStatus}`;
  processingStartedAt?: Date | null;
  uploadDate: Date;
  failureReason?: `${FailureReason}` | null;
}

/**
 * Reports a stuck document as failed. PDFs are read inside the server, so a
 * restart loses the work and nothing else would ever change the saved status.
 */
export const withCurrentStatus = <T extends StatusFields>(
  document: T,
  now = new Date()
): T => {
  const startedAt = document.processingStartedAt ?? document.uploadDate;
  const isStuck =
    document.status === DocumentStatus.PROCESSING &&
    now.getTime() - startedAt.getTime() > STUCK_AFTER_MS;

  return isStuck
    ? {
        ...document,
        status: DocumentStatus.FAILED,
        failureReason: FailureReason.UNREADABLE,
      }
    : document;
};
