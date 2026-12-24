import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { documentRepository } from "../repositories";
import type { Chunk } from "../utils/textChunker";

// Set before the import, which creates the SDK client, so no real key is used
process.env.GEMINI_API_KEY = "test";
const { default: documentIndexService } = await import(
  "./documentIndex.service"
);

const HOUR_MS = 60 * 60 * 1000;
const extractedText =
  "Cats sleep all day\n\n-- 1 of 2 --\n\nDogs bark at night\n\n-- 2 of 2 --\n\n";

/** Keeps the chunks of one document in memory instead of MongoDB */
const mockRepository = () => {
  let saved: Chunk[] = [];
  mock.method(documentRepository, "findChunks", async () => saved);
  mock.method(documentRepository, "updateDocument", (async (
    _id: string,
    { chunks }: { chunks: Chunk[] }
  ) => {
    saved = chunks;
  }) as never);
  return () => saved;
};

const mockGemini = (isWorking: () => boolean) =>
  mock.method(globalThis, "fetch", (async (_url: unknown, init: RequestInit) => {
    const { requests } = JSON.parse(String(init.body)) as {
      requests: unknown[];
    };
    return isWorking()
      ? Response.json({ embeddings: requests.map(() => ({ values: [1] })) })
      : Response.json({ error: { code: 400, message: "Broken" } }, { status: 400 });
  }) as never);

const ask = async (id: string) => {
  const chunks = await documentIndexService.findChunks(
    { _id: id, extractedText },
    "Do dogs bark?",
    1
  );
  // Embedding runs in the background
  await new Promise((resolve) => setTimeout(resolve, 20));
  return chunks;
};

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"] });
  mock.method(console, "error", () => {});
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

test("does not call Gemini on every question after embedding fails", async () => {
  const getSaved = mockRepository();
  let isWorking = false;
  const fetch = mockGemini(() => isWorking);

  await ask("failing");
  assert.equal(fetch.mock.callCount(), 1);

  const [chunk] = await ask("failing");
  assert.match(chunk!.content, /Dogs bark/);
  assert.equal(fetch.mock.callCount(), 1);

  isWorking = true;
  mock.timers.tick(HOUR_MS);
  await ask("failing");
  assert.equal(fetch.mock.callCount(), 2);
  assert.ok(getSaved().every(({ embedding }) => embedding?.length));
});

test("embeds a document saved without embeddings on its next question", async () => {
  const getSaved = mockRepository();
  await documentRepository.updateDocument("old", {
    chunks: [{ content: "Dogs bark", chunkIndex: 0, pageNumber: 1 }],
  });
  const fetch = mockGemini(() => true);

  await ask("old");
  assert.equal(fetch.mock.callCount(), 1);
  assert.ok(getSaved().every(({ embedding }) => embedding?.length));
});
