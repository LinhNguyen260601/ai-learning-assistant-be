import assert from "node:assert/strict";
import test from "node:test";
import { extractTextFromPdf } from "./pdfParser";

const makePdf = (text: string): Buffer => {
  const content = `BT /F1 18 Tf 60 740 Td (${text}) Tj ET`;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 800 800]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${content.length}>>stream\n${content}\nendstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj${object}endobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  const start = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.join("")}`;
  pdf += `trailer<</Size 6/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
};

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
