import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

// Set before the import, which creates the SDK client, so no real key is used
process.env.GEMINI_API_KEY = "test";
const { embedDocumentTexts, embedQueries } = await import("./geminiService");

interface EmbedBody {
  requests: {
    content: { parts: { text: string }[] };
    taskType?: string;
    outputDimensionality?: number;
  }[];
}

/**
 * Runs the real SDK against a fake network. Like Gemini, it answers with one
 * embedding for each request, however many parts that request has.
 */
const mockGemini = () => {
  const bodies: EmbedBody[] = [];
  mock.method(globalThis, "fetch", (async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as EmbedBody;
    const start = bodies.flatMap(({ requests }) => requests).length;
    bodies.push(body);
    return Response.json({
      embeddings: body.requests.map((_, i) => ({ values: [start + i] })),
    });
  }) as never);
  return bodies;
};

const getParts = ({ requests }: EmbedBody) =>
  requests.map(({ content }) => content.parts.map(({ text }) => text));

afterEach(() => mock.restoreAll());

test("embeds every part of a document on its own", async () => {
  const bodies = mockGemini();
  assert.deepEqual(await embedDocumentTexts(["one", "two", "three"]), [
    [0],
    [1],
    [2],
  ]);
  assert.equal(bodies.length, 1);
  assert.deepEqual(getParts(bodies[0]!), [
    ["title: none | text: one"],
    ["title: none | text: two"],
    ["title: none | text: three"],
  ]);
});

test("embeds a long document in batches and keeps the order", async () => {
  const bodies = mockGemini();
  const texts = Array.from({ length: 101 }, (_, i) => `text ${i}`);
  assert.deepEqual(
    await embedDocumentTexts(texts),
    texts.map((_, i) => [i])
  );
  assert.deepEqual(
    bodies.map(({ requests }) => requests.length),
    [100, 1]
  );
});

test("writes the search task into queries, not into taskType", async () => {
  const bodies = mockGemini();
  assert.equal((await embedQueries(["what?", "why?"])).length, 2);
  assert.deepEqual(getParts(bodies[0]!), [
    ["task: search result | query: what?"],
    ["task: search result | query: why?"],
  ]);
  for (const request of bodies[0]!.requests) {
    assert.equal(request.taskType, undefined);
    assert.equal(request.outputDimensionality, 256);
  }
});
