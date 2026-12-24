import { createRequire } from "node:module";
import { Worker } from "node:worker_threads";

const PDF_PARSE_PATH = createRequire(import.meta.url).resolve("pdf-parse");

// Kept as text so it runs the same from source and from the bundled dist/index.js
const WORKER_CODE = `
const { parentPort, workerData } = require("node:worker_threads");
const { PDFParse } = require(workerData.pdfParsePath);

(async () => {
  const parser = new PDFParse({ data: workerData.file });
  try {
    const { text } = await parser.getText();
    parentPort.postMessage(text);
  } finally {
    await parser.destroy().catch(() => {});
  }
})();
`;

/**
 * Extracts the text of a PDF file. Reading a long PDF keeps the CPU busy for
 * seconds, so it runs in its own thread and the server keeps answering.
 */
export const extractTextFromPdf = (file: Buffer): Promise<{ text: string }> =>
  new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_CODE, {
      eval: true,
      // The server's own Node flags could change how WORKER_CODE is read
      execArgv: [],
      workerData: { file: new Uint8Array(file), pdfParsePath: PDF_PARSE_PATH },
    });
    const fail = (cause: unknown) =>
      reject(new Error("Failed to extract text from PDF", { cause }));

    worker.once("message", (text: string) => {
      resolve({ text });
      // Gives the memory back right away
      void worker.terminate();
    });
    worker.once("error", fail);
    worker.once("exit", (code) => fail(`The PDF thread stopped with code ${code}`));
  });
