import mongoose, { Document, Types } from "mongoose";
import { Document as DocumentModel } from "../models";
import type { DocumentEntity } from "../types";
import type { Chunk } from "../utils/textChunker";

class DocumentRepository {
  public findDocument = async (
    query: Partial<DocumentEntity>
  ): Promise<(Document & DocumentEntity) | null> =>
    await DocumentModel.findOne(query);

  /**
   * Saves that the user opened the document and returns it without its text and
   * chunks, which are megabytes for a long PDF.
   */
  public openDocument = async (
    documentId: string,
    userId: string
  ): Promise<(Document & DocumentEntity) | null> =>
    await DocumentModel.findOneAndUpdate(
      { _id: documentId, userId: new mongoose.Types.ObjectId(userId) },
      { lastAccessed: new Date() },
      { new: true }
    )
      // The schema hides chunks.embedding, and MongoDB refuses a query that
      // leaves out both a field and its parent. The "+" drops the inner one.
      .select("-extractedText -chunks +chunks.embedding");

  /** The only query that also loads the embeddings */
  public findChunks = async (documentId: string): Promise<Chunk[]> => {
    const document = await DocumentModel.findById(documentId)
      .select("+chunks.embedding -extractedText")
      .lean();
    return document?.chunks ?? [];
  };

  public findDocumentsByUserId = async (
    userId: string
  ): Promise<DocumentEntity[]> => {
    const documents: DocumentEntity[] = await DocumentModel.aggregate([
      {
        $match: { userId: new mongoose.Types.ObjectId(userId) },
      },
      {
        $addFields: {
          documentIdString: { $toString: "$_id" },
        },
      },
      {
        $lookup: {
          from: "flashcards",
          localField: "documentIdString",
          foreignField: "documentId",
          as: "flashcardSets",
        },
      },
      {
        $lookup: {
          from: "quizzes",
          localField: "documentIdString",
          foreignField: "documentId",
          as: "quizzes",
        },
      },
      {
        $addFields: {
          flashcardCount: { $size: "$flashcardSets" },
          quizCount: { $size: "$quizzes" },
        },
      },
      {
        $project: {
          extractedText: 0,
          chunks: 0,
          flashcardSets: 0,
          quizzes: 0,
          documentIdString: 0,
        },
      },
      {
        $sort: { uploadDate: -1 },
      },
    ]);

    return documents;
  };

  public createDocument = async (
    payload: Partial<DocumentEntity> & { userId: Types.ObjectId }
  ) => {
    const document = await DocumentModel.create(payload);
    return document;
  };

  public updateDocument = async (
    documentId: string,
    payload: Partial<DocumentEntity> | any
  ) => {
    const document = await DocumentModel.findByIdAndUpdate(
      documentId,
      payload,
      {
        new: true,
      }
    );
    return document;
  };

  /** Saves how a run ended, unless a newer run has replaced it */
  public finishProcessing = async (
    documentId: string,
    startedAt: Date,
    payload: Partial<DocumentEntity>
  ): Promise<void> => {
    await DocumentModel.updateOne(
      { _id: documentId, processingStartedAt: startedAt },
      payload
    );
  };

  public getTotalDocuments = async (userId: string): Promise<number> => {
    const totalDocuments = await DocumentModel.countDocuments({
      userId: new mongoose.Types.ObjectId(userId),
    });
    return totalDocuments;
  };
}

export default new DocumentRepository();
