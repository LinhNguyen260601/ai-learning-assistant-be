import { unlink } from "fs/promises";
import { fileURLToPath } from "url";
import { dirname } from "path";
import { ENVIRONMENTS, STATUS_CODES } from "../constants";
import {
  documentRepository,
  flashcardRepository,
  quizRepository,
} from "../repositories";
import { DocumentStatus, type DocumentEntity, type Response } from "../types";
import { extractTextFromPdf } from "../utils";
import documentIndexService from "./documentIndex.service";
import documentStorageService, {
  getRawPublicId,
} from "./documentStorage.service";
import mongoose from "mongoose";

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

      // Create document record
      const document = await documentRepository.createDocument({
        userId: new mongoose.Types.ObjectId(userId),
        title,
        fileName: file.originalname,
        ...storedFiles,
        status: DocumentStatus.PROCESSING,
      });

      // Process PDF in background (in production, use a queue like Bull)
      this.processPDF(document._id.toString(), file.buffer).catch(
        (error: unknown) => {
          console.error("PDF processing failed", error);
        }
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

  private processPDF = async (
    documentId: string,
    fileBuffer: Buffer
  ): Promise<void> => {
    try {
      const { text } = await extractTextFromPdf(fileBuffer);

      await documentIndexService.index(documentId, text);

      // Update document
      await documentRepository.updateDocument(documentId, {
        extractedText: text,
        status: DocumentStatus.READY,
      });

      console.log(`PDF processed successfully for document ${documentId}`);
    } catch (error) {
      console.error("PDF processing failed", error);
      await documentRepository.updateDocument(documentId, {
        status: DocumentStatus.FAILED,
      });
      throw error;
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
          documents,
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

      const flashcardCount = await flashcardRepository.getFlashcardCount({
        documentId: document._id.toString(),
        userId: userIdObjectId,
      });
      const quizCount = await quizRepository.getQuizCount({
        documentId: document._id.toString(),
        userId: userIdObjectId,
      });

      document.lastAccessed = new Date();
      await document.save();

      // Combine document data with counts
      const documentData = document.toObject() as DocumentEntity & {
        flashcardCount: number;
        quizCount: number;
      };
      documentData.flashcardCount = flashcardCount;
      documentData.quizCount = quizCount;
      // Megabytes for a long PDF, and only the server needs them
      delete (documentData as Partial<DocumentEntity>).extractedText;
      delete (documentData as Partial<DocumentEntity>).chunks;

      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "Document fetched successfully",
        data: documentData,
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
