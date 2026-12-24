import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkPages, getPageNumbers, pagesToPrompt, splitPages } from "./textChunker";

const words = (count: number, word = "word") =>
  Array.from({ length: count }, (_, i) => `${word}${i}`).join(" ");

test("splits extracted text into numbered pages and skips empty ones", () => {
  const text = "\n\n-- 1 of 3 --\n\nSecond page\n\n-- 2 of 3 --\n\nThird\n\n-- 3 of 3 --\n\n";
  assert.deepEqual(splitPages(text), [
    { pageNumber: 2, text: "Second page" },
    { pageNumber: 3, text: "Third" },
  ]);
});

test("keeps text without page markers, with an unknown page", () => {
  assert.deepEqual(splitPages("Plain"), [{ pageNumber: 0, text: "Plain" }]);
  assert.deepEqual(splitPages(""), []);
});

test("groups short pages, splits long ones and keeps every page label", () => {
  const chunks = chunkPages([
    { pageNumber: 1, text: "short" },
    { pageNumber: 2, text: "also short" },
    { pageNumber: 3, text: words(1100) },
    { pageNumber: 4, text: "end" },
  ]);
  assert.deepEqual(
    chunks.map(({ content }) => getPageNumbers(content)),
    [[1, 2], [3], [3], [3, 4]]
  );
  assert.deepEqual(
    chunks.map(({ chunkIndex, pageNumber }) => [chunkIndex, pageNumber]),
    [[0, 1], [1, 3], [2, 3], [3, 3]]
  );
  const text = chunks.map(({ content }) => content).join(" ");
  assert.equal(new Set(text.match(/word\d+/g)).size, 1100);
  assert.deepEqual(chunkPages([]), []);
});

test("reaches the end of a document that is over the limit", () => {
  const pages = Array.from({ length: 100 }, (_, i) => ({
    pageNumber: i + 1,
    text: words(50),
  }));
  const full = pagesToPrompt(pages);
  assert.ok(full.includes("[Page 100]"));

  const cut = pagesToPrompt(pages, full.length / 4);
  assert.ok(cut.length <= full.length / 4);
  assert.ok(cut.includes("[Page 1]"));
  assert.match(cut, /\[Page 9\d\]/);
});
