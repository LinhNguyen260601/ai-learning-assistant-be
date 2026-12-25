import { unlink } from "fs/promises";
import { fileURLToPath } from "url";
import { dirname } from "path";
import { ENVIRONMENTS, STATUS_CODES } from "../constants";
import {
  documentRepository,
  flashcardRepository,
  quizRepository,
} from "../repositories";
import {
  DocumentStatus,
  FailureReason,
  type DocumentEntity,
  type Response,
} from "../types";
import { extractTextFromPdf, splitPages, withCurrentStatus } from "../utils";
import documentIndexService from "./documentIndex.service";
import documentStorageService, {
  getRawPublicId,
} from "./documentStorage.service";
import mongoose from "mongoose";

const DOWNLOAD_TIMEOUT_MS = 60_000;

const downloadFile = async (url: string): Promise<Buffer> => {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok)
    throw new Error(`Could not download the PDF: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

class DocumentService {
  public uploadDocument = async (
    userId: string,
    payload: DocumentEntity,
    file: Express.Multer.File
  ) => {
    try {
      if (!file)
        return {
          success: false,
          statusCode: STATUS_CODES.BAD_REQUEST,
          message: "Please upload a PDF file",
        };

      const { title } = payload;

      if (!title) {
        return {
          success: false,
          statusCode: STATUS_CODES.BAD_REQUEST,
          message: "Please provide a title for the document",
        };
      }

      const storedFiles = await documentStorageService.store(file.buffer);

      const startedAt = new Date();

      // Create document record
      const document = await documentRepository.createDocument({
        userId: new mongoose.Types.ObjectId(userId),
        title,
        fileName: file.originalname,
        ...storedFiles,
        status: DocumentStatus.PROCESSING,
        processingStartedAt: startedAt,
      });

      // Process PDF in background (in production, use a queue like Bull)
      void this.processPDF(
        document._id.toString(),
        startedAt,
        async () => file.buffer
      );

      return {
        success: true,
        statusCode: STATUS_CODES.CREATED,
        message: "Document uploaded successfully. Processing in progress...",
        data: document,
      };
    } catch (error) {
      throw error;
    }
  };

  /** Answers right away; the PDF is read in the background, as after an upload */
  public retryDocument = async (id: string, userId: string) => {
    const startedAt = new Date();
    const document = await documentRepository.claimForRetry(
      id,
      userId,
      startedAt
    );
    if (!document)
      return {
        success: false,
        statusCode: STATUS_CODES.NOT_FOUND,
        message: "Document not found or cannot be processed again",
      };

    void this.processPDF(id, startedAt, () => downloadFile(document.filePath));

    return {
      success: true,
      statusCode: STATUS_CODES.OK,
      message: "Processing the document again",
    };
  };

  /** Reads the PDF and saves the result. Never throws, so it can run alone. */
  private processPDF = async (
    documentId: string,
    startedAt: Date,
    loadFile: () => Promise<Buffer>
  ): Promise<void> => {
    try {
      const result = await this.readPDF(documentId, loadFile);
      try {
        await documentRepository.finishProcessing(
          documentId,
          startedAt,
          result
        );
      } catch (error) {
        // The text may be too large to store, but a failure still fits
        console.error("Could not save the PDF's text", error);
        await documentRepository.finishProcessing(documentId, startedAt, {
          status: DocumentStatus.FAILED,
          failureReason: FailureReason.UNREADABLE,
        });
      }
    } catch (error) {
      // The database is down. The document counts as stuck after a while.
      console.error("Could not save how PDF processing ended", error);
    }
  };

  private readPDF = async (
    documentId: string,
    loadFile: () => Promise<Buffer>
  ): Promise<Partial<DocumentEntity>> => {
    try {
      const { text } = await extractTextFromPdf(await loadFile());
      // A scan still has page markers, so the raw text is not empty
      if (splitPages(text).length === 0)
        return {
          status: DocumentStatus.FAILED,
          failureReason: FailureReason.NO_TEXT,
        };

      await documentIndexService.index(documentId, text);
      return { status: DocumentStatus.READY, extractedText: text };
    } catch (error) {
      console.error("PDF processing failed", error);
      return {
        status: DocumentStatus.FAILED,
        failureReason: FailureReason.UNREADABLE,
      };
    }
  };

  public getDocuments = async (
    userId: string
  ): Promise<Response<{ documents: DocumentEntity[]; count: number }>> => {
    try {
      const [savedDocuments, flashcardCounts, quizCounts] = await Promise.all([
        documentRepository.findDocumentsByUserId(userId),
        flashcardRepository.countByDocument(userId),
        quizRepository.countByDocument(userId),
      ]);
      const documents = savedDocuments.map((document) => ({
        ...document,
        flashcardCount: flashcardCounts.get(String(document._id)) ?? 0,
        quizCount: quizCounts.get(String(document._id)) ?? 0,
      }));
      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "Documents fetched successfully",
        data: {
          documents: documents.map((document) => withCurrentStatus(document)),
          count: documents.length,
        },
      };
    } catch (error) {
      throw error;
    }
  };

  public getDocument = async (
    id: string,
    userId: string
  ): Promise<
    Response<DocumentEntity & { flashcardCount: number; quizCount: number }>
  > => {
    try {
      const document = await documentRepository.openDocument(id, userId);

      if (!document)
        return {
          success: false,
          statusCode: STATUS_CODES.NOT_FOUND,
          message: "Document not found",
        };

      const ofDocument = {
        documentId: document._id.toString(),
        userId: new mongoose.Types.ObjectId(userId),
      };
      const [flashcardCount, quizCount] = await Promise.all([
        flashcardRepository.getFlashcardCount(ofDocument),
        quizRepository.getQuizCount(ofDocument),
      ]);

      // Combine document data with counts
      const documentData = document.toObject() as DocumentEntity & {
        flashcardCount: number;
        quizCount: number;
      };
      documentData.flashcardCount = flashcardCount;
      documentData.quizCount = quizCount;

      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "Document fetched successfully",
        data: withCurrentStatus(documentData),
      };
    } catch (error) {
      throw error;
    }
  };

  public deleteDocument = async (id: string, userId: string) => {
    try {
      const userIdObjectId = new mongoose.Types.ObjectId(userId);
      const document = await documentRepository.findDocument({
        _id: id,
        userId: userIdObjectId,
      });

      if (!document)
        return {
          success: false,
          statusCode: STATUS_CODES.NOT_FOUND,
          message: "Document not found",
        };

      await documentStorageService.remove({
        // Documents saved before the id was kept still have it in the address
        cloudinaryPublicId:
          document.cloudinaryPublicId ?? getRawPublicId(document.filePath),
        thumbnailPublicId: document.thumbnailPublicId,
      });

      // Delete related flashcards and quizzes
      await Promise.all([
        flashcardRepository.deleteByDocumentId(
          userIdObjectId.toString(),
          document._id.toString()
        ),
        quizRepository.deleteByDocumentId(
          userIdObjectId.toString(),
          document._id.toString()
        ),
      ]);

      // Delete document from database
      await document.deleteOne();

      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "Document deleted successfully",
      };
    } catch (error) {
      throw error;
    }
  };
}

export default new DocumentService();
