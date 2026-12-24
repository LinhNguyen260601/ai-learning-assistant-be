export interface Page {
  pageNumber: number;
  text: string;
}

export interface Chunk {
  content: string;
  chunkIndex: number;
  pageNumber: number;
  embedding?: number[] | null;
}

// pdf-parse writes this line after the text of every page
const PAGE_MARKER = /\n*-- (\d+) of \d+ --\n*/;

/**
 * Splits text extracted from a PDF back into its pages.
 * Works on documents saved before page numbers were kept, because their text
 * still has the markers.
 */
export const splitPages = (extractedText: string): Page[] => {
  // The capture group puts page numbers between the texts: [text, "1", text, "2", ""]
  const parts = extractedText.split(PAGE_MARKER);
  const pages: Page[] = [];

  for (let i = 0; i < parts.length; i += 2) {
    const text = parts[i]?.trim();
    if (!text) continue;
    pages.push({ pageNumber: Number(parts[i + 1] ?? 0), text });
  }
  return pages;
};

const formatPage = ({ pageNumber, text }: Page): string =>
  pageNumber ? `[Page ${pageNumber}]\n${text}` : text;

/**
 * Groups pages into chunks of at most `chunkSize` words, and splits pages that
 * are longer. Each page keeps its label, so an answer can cite the exact page.
 */
export const chunkPages = (
  pages: Page[],
  chunkSize = 500,
  overlap = 50
): Chunk[] => {
  const pieces = pages.flatMap(({ pageNumber, text }) => {
    const words = text.split(/\s+/).filter(Boolean);
    const parts: (Page & { wordCount: number })[] = [];
    for (let i = 0; i < words.length; i += chunkSize - overlap) {
      const part = words.slice(i, i + chunkSize);
      parts.push({ pageNumber, text: part.join(" "), wordCount: part.length });
      if (i + chunkSize >= words.length) break;
    }
    return parts;
  });

  const groups: (typeof pieces)[] = [];
  let wordCount = Infinity;
  for (const piece of pieces) {
    if (wordCount + piece.wordCount > chunkSize) {
      groups.push([]);
      wordCount = 0;
    }
    groups.at(-1)!.push(piece);
    wordCount += piece.wordCount;
  }

  return groups.map((group, chunkIndex) => ({
    content: group.map(formatPage).join("\n\n"),
    chunkIndex,
    pageNumber: group[0]!.pageNumber,
  }));
};

/** The pages labelled in a text */
export const getPageNumbers = (text: string): number[] =>
  [...text.matchAll(/^\[Page (\d+)\]$/gm)].map(([, page]) => Number(page));

/**
 * Joins pages into one labelled text for a prompt. A document over the limit
 * loses evenly spaced pages instead of its whole ending.
 */
export const pagesToPrompt = (pages: Page[], maxLength = 600_000): string => {
  const full = pages.map(formatPage).join("\n\n");
  if (full.length <= maxLength) return full;

  const keepCount = Math.max(
    1,
    Math.floor((pages.length * maxLength) / full.length)
  );
  const step = pages.length / keepCount;
  return Array.from(
    { length: keepCount },
    (_, i) => pages[Math.floor(i * step)]!
  )
    .map(formatPage)
    .join("\n\n")
    .slice(0, maxLength);
};
