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

  /** A user's documents, newest first, without their text and chunks */
  public findDocumentsByUserId = async (userId: string) =>
    await DocumentModel.find({ userId: new mongoose.Types.ObjectId(userId) })
      // The schema hides chunks.embedding, and MongoDB refuses a query that
      // leaves out both a field and its parent. The "+" drops the inner one.
      .select("-extractedText -chunks +chunks.embedding")
      .sort({ uploadDate: -1 })
      .lean();

  /** The title of each of a user's documents, by document id */
  public findTitles = async (userId: string): Promise<Map<string, string>> => {
    const documents = await DocumentModel.find({
      userId: new mongoose.Types.ObjectId(userId),
    })
      .select("title")
      .lean();
    return new Map(documents.map(({ _id, title }) => [String(_id), title]));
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

  public getTotalDocuments = async (userId: string): Promise<number> => {
    const totalDocuments = await DocumentModel.countDocuments({
      userId: new mongoose.Types.ObjectId(userId),
    });
    return totalDocuments;
  };
}

export default new DocumentRepository();
