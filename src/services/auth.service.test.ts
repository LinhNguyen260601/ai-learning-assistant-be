import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { afterEach, mock, test } from "node:test";
import { cloudinary } from "../config";
import { userRepository } from "../repositories";
import type { UserEntity } from "../types";
import authService from "./auth.service";

type Callback = (error?: unknown, result?: unknown) => void;

const file = { buffer: Buffer.from("image") } as Express.Multer.File;

const mockUser = () => {
  mock.method(userRepository, "findUser", (async () => ({
    username: "linh",
  })) as never);
  return mock.method(userRepository, "updateUser", (async (
    _id: string,
    user: Partial<UserEntity>
  ) => user) as never);
};

const mockUpload = (error: unknown, result?: unknown) =>
  mock.method(cloudinary.uploader, "upload_stream", ((
    _options: unknown,
    callback: Callback
  ) =>
    new Writable({
      write: (_chunk, _encoding, done) => done(),
      final: (done) => {
        done();
        callback(error, result);
      },
    })) as never);

afterEach(() => mock.restoreAll());

test("saves the address of the uploaded profile image", async () => {
  mockUser();
  mockUpload(undefined, { secure_url: "https://cdn/a.jpg" });
  const response = await authService.updateMe({}, "id", file);
  assert.equal(response.statusCode, 200);
  assert.equal(response.data?.user.profileImage, "https://cdn/a.jpg");
});

test("answers 400 when Cloudinary cannot read the image", async () => {
  mock.method(console, "error", () => {});
  const updateUser = mockUser();
  mockUpload({ message: "Invalid image file", http_code: 400 });
  assert.deepEqual(await authService.updateMe({}, "id", file), {
    success: false,
    statusCode: 400,
    message: "The profile image is damaged or not a supported image",
  });
  assert.equal(updateUser.mock.callCount(), 0);
});

// Uses the real SDK, against a closed port. index.ts stops the whole server on
// an unhandled rejection, and node:test fails a test that leaves one.
test("answers 500 when Cloudinary is down, with no unhandled rejection", async () => {
  mock.method(console, "error", () => {});
  const updateUser = mockUser();
  const { upload_prefix, cloud_name, api_key, api_secret } =
    cloudinary.config();
  cloudinary.config({
    upload_prefix: "https://127.0.0.1:1",
    cloud_name: "test",
    api_key: "test",
    api_secret: "test",
  });
  try {
    assert.deepEqual(await authService.updateMe({}, "id", file), {
      success: false,
      statusCode: 500,
      message: "Could not upload the profile image, please try again later",
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
  } finally {
    cloudinary.config({ upload_prefix, cloud_name, api_key, api_secret });
  }
  assert.equal(updateUser.mock.callCount(), 0);
});
