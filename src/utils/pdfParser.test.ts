import assert from "node:assert/strict";
import test from "node:test";
import { makePdf } from "../test/makePdf";
import { extractTextFromPdf } from "./pdfParser";

test("reads the text with its page markers", async () => {
  const { text } = await extractTextFromPdf(makePdf("Hello from a PDF"));
  assert.match(text, /Hello from a PDF/);
  assert.match(text, /-- 1 of 1 --/);
});

test("rejects a file that is not a PDF", async () => {
  await assert.rejects(
    extractTextFromPdf(Buffer.from("not a pdf")),
    /Failed to extract text from PDF/
  );
});
