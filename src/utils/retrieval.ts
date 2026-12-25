import type { Chunk } from "./textChunker";

const STOP_WORDS = new Set(
  "the is at which on a an and or but in with to for of as by this that it what how why are was be".split(
    " "
  )
);

// Letters of any language, plus the signs in names such as C++, C# and Node.js
const toWords = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+(?:[.'-][\p{L}\p{M}\p{N}]+)*[+#]*/gu) ??
  [];

const cosineSimilarity = (a: number[], b: number[]): number => {
  let dot = 0,
    normA = 0,
    normB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!,
      y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
};

const takeBest = <T extends Chunk>(
  chunks: T[],
  getScore: (chunk: T) => number,
  maxChunks: number
): T[] =>
  chunks
    .map((chunk) => ({ chunk, score: getScore(chunk) }))
    .filter(({ score }) => score > 0)
    .sort(
      (a, b) => b.score - a.score || a.chunk.chunkIndex - b.chunk.chunkIndex
    )
    .slice(0, maxChunks)
    .map(({ chunk }) => chunk);

/** Finds the chunks closest in meaning, even when the languages differ */
export const findChunksByMeaning = <T extends Chunk>(
  chunks: T[],
  queryEmbedding: number[],
  maxChunks: number
): T[] =>
  takeBest(
    chunks,
    ({ embedding }) =>
      embedding?.length ? cosineSimilarity(embedding, queryEmbedding) : 0,
    maxChunks
  );

/** Finds the chunks that share the most words with the query */
export const findChunksByWords = <T extends Chunk>(
  chunks: T[],
  query: string,
  maxChunks: number
): T[] => {
  const queryWords = [
    ...new Set(toWords(query).filter((word) => !STOP_WORDS.has(word))),
  ];

  return takeBest(
    chunks,
    ({ content }) => {
      const words = toWords(content);
      if (words.length === 0) return 0;

      let score = 0;
      for (const queryWord of queryWords) {
        const count = words.filter((word) => word === queryWord).length;
        // Finding another query word matters more than repeating the same one
        if (count > 0) score += 2 + Math.log(count);
      }
      return score / Math.pow(words.length, 0.25);
    },
    maxChunks
  );
};

// Models also write several pages in one bracket, such as [p. 2, p. 3]
const CITATION = /\s*\[(pp?\. ?\d+(?:(?:, ?| and |; ?)(?:pp?\. ?)?\d+)*)\]/g;

/**
 * Rewrites citations to one bracket for each page, and removes pages that the
 * model was never shown
 */
export const cleanCitations = (answer: string, knownPages: number[]): string =>
  answer.replace(CITATION, (_citation, list: string) =>
    (list.match(/\d+/g) ?? [])
      .filter((page) => knownPages.includes(Number(page)))
      .map((page) => ` [p. ${page}]`)
      .join("")
  );

// The end of a text that could still become a citation
const OPEN_CITATION = /\s*(?:\[(?:p[^\]\n]*)?)?$/;

/**
 * Cleans the citations of an answer that is still being written. Holds back
 * the start of a citation until the rest has arrived. Joined, the pieces equal
 * `cleanCitations` of the whole answer.
 */
export async function* cleanCitationStream(
  parts: AsyncIterable<string>,
  knownPages: number[]
): AsyncGenerator<string> {
  let waiting = "";
  for await (const part of parts) {
    waiting += part;
    const end = waiting.search(OPEN_CITATION);
    const piece = cleanCitations(waiting.slice(0, end), knownPages);
    waiting = waiting.slice(end);
    if (piece) yield piece;
  }
  const rest = cleanCitations(waiting, knownPages);
  if (rest) yield rest;
}
