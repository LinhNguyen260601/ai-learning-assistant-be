import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, mock, test } from "node:test";
import express from "express";
import type { ChatEvent } from "../types";

// Set before the import, which creates the SDK client, so no real key is used
process.env.GEMINI_API_KEY = "test";
const { default: aiController } = await import("./ai.controller");
const { default: aiService } = await import("../services/ai.service");

const DONE = { type: "done", data: { answer: "A" } } as ChatEvent;

const mockEvents = (events: () => AsyncGenerator<ChatEvent>) =>
  mock.method(aiService, "chatStream", (async () => ({
    success: true,
    events: events(),
  })) as never);

/** Starts a real server, because leaving early only shows on a real socket */
const withServer = async (run: (url: string) => Promise<void>) => {
  const app = express();
  app.post("/", aiController.chatStream);
  const server = app.listen(0);
  await once(server, "listening");
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
};

beforeEach(() => {
  mock.method(console, "error", () => {});
});
afterEach(() => mock.restoreAll());

test("sends each piece at once, one JSON object on a line", async () => {
  let finish = () => {};
  const wait = new Promise<void>((resolve) => (finish = resolve));
  mockEvents(async function* () {
    yield { type: "text", text: "Một\ndòng" };
    await wait;
    yield DONE;
  });
  await withServer(async (url) => {
    const response = await fetch(url, { method: "POST" });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type")!, /application\/x-ndjson/);
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    // Arrives while the answer is still being written
    assert.equal(
      (await reader.read()).value,
      '{"type":"text","text":"Một\\ndòng"}\n'
    );
    finish();
    assert.equal((await reader.read()).value, `${JSON.stringify(DONE)}\n`);
    assert.equal((await reader.read()).done, true);
  });
});

test("ends with an error line when the answer fails halfway", async () => {
  mockEvents(async function* () {
    yield { type: "text", text: "Half" };
    throw new Error("Failed to chat with context");
  });
  await withServer(async (url) => {
    const lines = (await (await fetch(url, { method: "POST" })).text()).split("\n");
    assert.deepEqual(JSON.parse(lines[1]!), {
      type: "error",
      message: "Failed to chat with context",
    });
  });
});

test("answers with a normal error before writing starts", async () => {
  const failure = { success: false, statusCode: 404, message: "Not ready" };
  mock.method(aiService, "chatStream", (async () => failure) as never);
  await withServer(async (url) => {
    const response = await fetch(url, { method: "POST" });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), failure);
  });
});

test("finishes the answer after the student has left", async () => {
  let leave = () => {};
  const left = new Promise<void>((resolve) => (leave = resolve));
  let finish = () => {};
  const finished = new Promise<void>((resolve) => (finish = resolve));
  mockEvents(async function* () {
    yield { type: "text", text: "Half" };
    await left;
    yield { type: "text", text: " more" };
    yield DONE;
    finish();
  });
  await withServer(async (url) => {
    const controller = new AbortController();
    const response = await fetch(url, {
      method: "POST",
      signal: controller.signal,
    });
    await response.body!.getReader().read();
    controller.abort();
    // Gives the server time to notice the closed connection
    await new Promise((resolve) => setTimeout(resolve, 100));
    leave();
    await finished;
  });
});
