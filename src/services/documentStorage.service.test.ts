import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { afterEach, mock, test } from "node:test";
import { cloudinary } from "../config";
import documentStorageService, {
  getRawPublicId,
} from "./documentStorage.service";

type Options = { resource_type: "raw" | "image" };
type Callback = (error?: unknown, result?: unknown) => void;

const pdf = { secure_url: "https://cdn/a.pdf", public_id: "a.pdf", bytes: 9 };
const image = { secure_url: "https://cdn/a.jpg", public_id: "a-cover" };

/** Answers each upload by its type; an Error makes that upload fail */
const mockUploads = (results: { raw: unknown; image: unknown }) =>
  mock.method(cloudinary.uploader, "upload_stream", ((
    options: Options,
    callback: Callback
  ) =>
    new Writable({
      write: (_chunk, _encoding, done) => done(),
      final: (done) => {
        done();
        const result = results[options.resource_type];
        if (result instanceof Error) callback(result);
        else callback(undefined, result);
      },
    })) as never);

const mockDestroy = () =>
  mock.method(cloudinary.uploader, "destroy", (async () => ({
    result: "ok",
  })) as never);

afterEach(() => mock.restoreAll());

test("stores the PDF and a picture of its first page", async () => {
  const upload = mockUploads({ raw: pdf, image });
  assert.deepEqual(await documentStorageService.store(Buffer.from("pdf")), {
    filePath: "https://cdn/a.pdf",
    fileSize: 9,
    cloudinaryPublicId: "a.pdf",
    thumbnailUrl: "https://cdn/a.jpg",
    thumbnailPublicId: "a-cover",
  });
  const options = upload.mock.calls
    .map((call) => call.arguments[0] as unknown as Record<string, unknown>)
    .find(({ resource_type }) => resource_type === "image");
  assert.equal(options?.format, "jpg");
  assert.equal((options?.transformation as { page: number }[])[0]?.page, 1);
});

test("keeps the PDF when the picture fails", async () => {
  mock.method(console, "error", () => {});
  mockUploads({ raw: pdf, image: new Error("Invalid image file") });
  assert.deepEqual(await documentStorageService.store(Buffer.from("pdf")), {
    filePath: "https://cdn/a.pdf",
    fileSize: 9,
    cloudinaryPublicId: "a.pdf",
  });
});

test("fails without leaving a picture behind when the PDF fails", async () => {
  mockUploads({ raw: new Error("down"), image });
  const destroy = mockDestroy();
  await assert.rejects(documentStorageService.store(Buffer.from("pdf")), /down/);
  assert.deepEqual(
    destroy.mock.calls.map((call) => call.arguments),
    [["a-cover", { resource_type: "image", invalidate: true }]]
  );
});

test("deletes the PDF and the picture", async () => {
  const destroy = mockDestroy();
  await documentStorageService.remove({
    cloudinaryPublicId: "a.pdf",
    thumbnailPublicId: "a-cover",
  });
  assert.deepEqual(
    destroy.mock.calls.map((call) => call.arguments),
    [
      ["a.pdf", { resource_type: "raw", invalidate: true }],
      ["a-cover", { resource_type: "image", invalidate: true }],
    ]
  );
});

test("deletes the other file when one fails, and nothing for older documents", async () => {
  mock.method(console, "error", () => {});
  const destroy = mock.method(cloudinary.uploader, "destroy", (async () => {
    throw new Error("down");
  }) as never);
  await documentStorageService.remove({
    cloudinaryPublicId: "a.pdf",
    thumbnailPublicId: "a-cover",
  });
  assert.equal(destroy.mock.callCount(), 2);
  await documentStorageService.remove({});
  assert.equal(destroy.mock.callCount(), 2);
});

test("finds the id of a stored PDF in its address", () => {
  assert.equal(
    getRawPublicId(
      "https://res.cloudinary.com/demo/raw/upload/v1700000000/ai-learning-assistant/b%C3%A0i%201_x.pdf"
    ),
    "ai-learning-assistant/bài 1_x.pdf"
  );
  assert.equal(getRawPublicId("/uploads/documents/a.pdf"), undefined);
});

// Uses the real SDK, against a closed port. index.ts stops the whole server on
// an unhandled rejection, and node:test fails a test that leaves one.
test("a failed upload leaves no unhandled rejection", async () => {
  mock.method(console, "error", () => {});
  const { upload_prefix, cloud_name, api_key, api_secret } =
    cloudinary.config();
  cloudinary.config({
    upload_prefix: "https://127.0.0.1:1",
    cloud_name: "test",
    api_key: "test",
    api_secret: "test",
  });
  try {
    await assert.rejects(
      documentStorageService.store(Buffer.from("pdf")),
      /ECONNREFUSED/
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
  } finally {
    cloudinary.config({ upload_prefix, cloud_name, api_key, api_secret });
  }
});
