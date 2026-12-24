import { documentRepository } from "../repositories";
import {
  chunkPages,
  embedDocumentTexts,
  embedQueries,
  findChunksByMeaning,
  findChunksByWords,
  splitPages,
  type Chunk,
} from "../utils";

interface IndexedDocument {
  _id: unknown;
  extractedText: string;
}

/** How long to wait after a failure, because every try uses the Gemini quota */
const RETRY_AFTER_MS = 60 * 60 * 1000;

/** Splits a document into searchable chunks and finds the ones a question needs */
class DocumentIndexService {
  /** Documents being embedded now, so two questions do not start it twice */
  private embedding = new Set<string>();
  /** When embedding a document last failed. A restart forgets this. */
  private failedAt = new Map<string, number>();

  /**
   * Saves the chunks, which makes the document searchable by its words, and adds
   * the embeddings in the background.
   */
  public index = async (
    documentId: string,
    extractedText: string
  ): Promise<Chunk[]> => {
    const chunks = chunkPages(splitPages(extractedText));
    await documentRepository.updateDocument(documentId, { chunks });
    void this.addEmbeddings(documentId, chunks);
    return chunks;
  };

  /** Never throws. After a failure, a question tries again, but not too soon. */
  private addEmbeddings = async (
    documentId: string,
    chunks: Chunk[]
  ): Promise<void> => {
    if (chunks.length === 0 || this.embedding.has(documentId)) return;

    this.embedding.add(documentId);
    try {
      const embeddings = await embedDocumentTexts(
        chunks.map(({ content }) => content)
      );
      await documentRepository.updateDocument(documentId, {
        chunks: chunks.map((chunk, i) => ({
          ...chunk,
          embedding: embeddings[i],
        })),
      });
      this.failedAt.delete(documentId);
    } catch (error) {
      this.failedAt.set(documentId, Date.now());
      console.error("Embedding failed, search matches words for now", error);
    } finally {
      this.embedding.delete(documentId);
    }
  };

  /**
   * Finds chunks for a question. `previousQuestion` gives meaning to follow-ups
   * such as "explain that more simply", which say nothing on their own.
   */
  public findChunks = async (
    document: IndexedDocument,
    question: string,
    maxChunks: number,
    previousQuestion?: string
  ): Promise<Chunk[]> => {
    const chunks = await this.getChunks(document);
    const queries = previousQuestion
      ? [question, `${previousQuestion}\n${question}`]
      : [question];

    const results = await this.search(chunks, queries, maxChunks);

    // Take turns between the queries, so neither crowds the other out
    const found = new Set<Chunk>();
    for (let rank = 0; rank < maxChunks; rank++)
      for (const result of results)
        if (result[rank] && found.size < maxChunks) found.add(result[rank]);

    // No match at all still deserves some context, such as the introduction
    const selected = found.size > 0 ? [...found] : chunks.slice(0, maxChunks);
    return selected.sort((a, b) => a.chunkIndex - b.chunkIndex);
  };

  private search = async (
    chunks: Chunk[],
    queries: string[],
    maxChunks: number
  ): Promise<Chunk[][]> => {
    const byWords = () =>
      queries.map((query) => findChunksByWords(chunks, query, maxChunks));
    if (!chunks.some(({ embedding }) => embedding?.length)) return byWords();

    try {
      const embeddings = await embedQueries(queries);
      return embeddings.map((embedding) =>
        findChunksByMeaning(chunks, embedding, maxChunks)
      );
    } catch (error) {
      console.error("Embedding failed, matching words instead", error);
      return byWords();
    }
  };

  /** Loads the chunks, and indexes documents that have no embeddings yet */
  private getChunks = async (document: IndexedDocument): Promise<Chunk[]> => {
    const id = String(document._id);
    const saved = await documentRepository.findChunks(id);
    const failedAt = this.failedAt.get(id);
    const failedRecently =
      failedAt !== undefined && Date.now() - failedAt < RETRY_AFTER_MS;
    const isReady =
      this.embedding.has(id) ||
      (failedRecently && saved.length > 0) ||
      saved.some(({ embedding }) => embedding?.length);
    return isReady ? saved : this.index(id, document.extractedText);
  };
}

export default new DocumentIndexService();
