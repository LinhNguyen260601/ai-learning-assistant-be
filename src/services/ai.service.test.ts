import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { ChatHistory } from "../models";
import { documentRepository } from "../repositories";
import type { ChatEvent } from "../types";

// Set before the import, which creates the SDK client, so no real key is used
process.env.GEMINI_API_KEY = "test";
const { default: aiService } = await import("./ai.service");
const { default: documentIndexService } = await import(
  "./documentIndex.service"
);

const ID = "6b2c88071bcfb31b3fcc13cd";
const body = { documentId: ID, question: "What does osmosis do?" };

/** Runs the real SDK against a fake network that sends these pieces */
const mockGemini = (pieces: string[], status = 200) =>
  mock.method(globalThis, "fetch", (async () =>
    status === 200
      ? new Response(
          pieces
            .map(
              (text) =>
                `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`
            )
            .join(""),
          { headers: { "Content-Type": "text/event-stream" } }
        )
      : Response.json({ error: { code: status } }, { status })) as never);

const mockHistory = () => {
  const history = {
    _id: ID,
    messages: [] as { role: string; content: string }[],
    save: mock.fn(async () => {}),
  };
  mock.method(ChatHistory, "findOne", (async () => history) as never);
  return history;
};

const ask = async (onEvent?: (event: ChatEvent) => void) => {
  const response = await aiService.chatStream(body, ID);
  assert.ok(response.success);
  const events: ChatEvent[] = [];
  for await (const event of response.events) {
    onEvent?.(event);
    events.push(event);
  }
  return events;
};

beforeEach(() => {
  mock.method(console, "error", () => {});
  mock.method(documentRepository, "findDocument", (async () => ({
    _id: ID,
  })) as never);
  mock.method(documentIndexService, "findChunks", (async () => [
    { chunkIndex: 4, content: "[Page 2]\nOsmosis moves water." },
  ]) as never);
});
afterEach(() => mock.restoreAll());

test("sends the answer in pieces, then saves it", async () => {
  mockGemini(["It moves", " water [p. ", "2] [p. 7]."]);
  const history = mockHistory();
  const events = await ask((event) => {
    if (event.type === "text") assert.equal(history.save.mock.callCount(), 0);
  });
  assert.deepEqual(events, [
    { type: "text", text: "It moves" },
    { type: "text", text: " water" },
    { type: "text", text: " [p. 2]." },
    {
      type: "done",
      data: {
        question: body.question,
        answer: "It moves water [p. 2].",
        relevantChunks: [4],
        chatHistoryId: ID,
      },
    },
  ]);
  assert.equal(history.save.mock.callCount(), 1);
  assert.deepEqual(
    history.messages.map(({ role, content }) => [role, content]),
    [
      ["user", body.question],
      ["assistant", "It moves water [p. 2]."],
    ]
  );
});

test("saves nothing when Gemini fails or stays silent", async () => {
  const history = mockHistory();
  mockGemini([], 429);
  await assert.rejects(ask(), /usage limit/);
  mock.restoreAll();
  mock.method(console, "error", () => {});
  mock.method(documentRepository, "findDocument", (async () => ({
    _id: ID,
  })) as never);
  mock.method(documentIndexService, "findChunks", (async () => []) as never);
  mock.method(ChatHistory, "findOne", (async () => history) as never);
  mockGemini([""]);
  await assert.rejects(ask(), /Failed to chat with context/);
  assert.equal(history.save.mock.callCount(), 0);
  assert.equal(history.messages.length, 0);
});

test("says that the document is not ready before writing starts", async () => {
  mock.method(documentRepository, "findDocument", (async () => null) as never);
  const response = await aiService.chatStream(body, ID);
  assert.ok(!response.success);
  assert.equal(response.statusCode, 404);
});
