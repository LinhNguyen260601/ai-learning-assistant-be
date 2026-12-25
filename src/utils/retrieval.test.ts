import assert from "node:assert/strict";
import { test } from "node:test";
import {
  findChunksByMeaning,
  findChunksByWords,
  cleanCitations,
  cleanCitationStream,
} from "./retrieval";

const chunk = (chunkIndex: number, content: string, embedding?: number[]) => ({
  chunkIndex,
  content,
  embedding,
  pageNumber: chunkIndex + 1,
});
const indexes = (chunks: { chunkIndex: number }[]) =>
  chunks.map(({ chunkIndex }) => chunkIndex);

test("finds words that would break a regular expression", () => {
  const chunks = [chunk(0, "Java is a language"), chunk(1, "C++ is fast")];
  assert.deepEqual(indexes(findChunksByWords(chunks, "What is C++?", 3)), [1]);
  assert.deepEqual(findChunksByWords(chunks, "(abc [", 3), []);
});

test("matches whole Vietnamese words", () => {
  const chunks = [chunk(0, "Quang hợp ở cây"), chunk(1, "Hô hấp tế bào")];
  assert.deepEqual(indexes(findChunksByWords(chunks, "tế bào là gì", 3)), [1]);
});

test("prefers a chunk with more of the query's words", () => {
  const chunks = [chunk(0, "state state state"), chunk(1, "state and props")];
  assert.equal(findChunksByWords(chunks, "state props", 1)[0]?.chunkIndex, 1);
});

test("orders chunks by meaning and skips those without an embedding", () => {
  const chunks = [
    chunk(0, "a", [1, 0]),
    chunk(1, "b", [0.6, 0.8]),
    chunk(2, "c"),
  ];
  assert.deepEqual(indexes(findChunksByMeaning(chunks, [0, 1], 3)), [1]);
  assert.deepEqual(indexes(findChunksByMeaning(chunks, [1, 0.1], 3)), [0, 1]);
});

test("removes citations of pages that were not in the context", () => {
  assert.equal(
    cleanCitations("Yes [p. 2] [p. 9]. No[p.3].", [2, 3]),
    "Yes [p. 2]. No [p. 3]."
  );
});

test("splits citations of several pages", () => {
  assert.equal(
    cleanCitations("A [p. 2, p. 3, p. 9]. B [pp. 2, 3]. Use `[]` and [1].", [2, 3]),
    "A [p. 2] [p. 3]. B [p. 2] [p. 3]. Use `[]` and [1]."
  );
});

const stream = async function* (parts: string[]) {
  yield* parts;
};

test("cleans citations the same way wherever the answer is split", async () => {
  const answer =
    "Yes [p. 2] [p. 9]. No[p.3]. Both [pp. 2, 3].\n\nUse `[]`, [1] and [page";
  const expected = cleanCitations(answer, [2, 3]);
  for (let i = 0; i <= answer.length; i++)
    for (let j = i; j <= answer.length; j++) {
      const parts = [answer.slice(0, i), answer.slice(i, j), answer.slice(j)];
      const pieces: string[] = [];
      for await (const piece of cleanCitationStream(stream(parts), [2, 3]))
        pieces.push(piece);
      assert.equal(pieces.join(""), expected);
    }
});

test("holds back a citation until it is complete", async () => {
  const pieces: string[] = [];
  const parts = ["Water moves", " [p", ". 9", "] fast", " [p. 2", "]"];
  for await (const piece of cleanCitationStream(stream(parts), [2]))
    pieces.push(piece);
  assert.deepEqual(pieces, ["Water moves", " fast", " [p. 2]"]);
});
