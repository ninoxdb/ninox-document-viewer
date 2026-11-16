/** Raised when a page range string cannot be parsed. */
export class PageRangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PageRangeError";
  }
}

/**
 * Parses a page range like `1-3, 5, 8-` into zero-based page indices.
 *
 * Open ends are allowed (`-3`, `8-`), ranges may run backwards (`5-3`), and
 * duplicates are kept in the order given, so the result can reorder pages.
 *
 * @param input - Range expression with 1-based page numbers.
 * @param pageCount - Number of pages in the document.
 * @returns Zero-based indices.
 * @throws {PageRangeError} For syntax errors, page numbers out of range or an empty result.
 * @example
 * parsePageRange("1-3, 5", 10); // [0, 1, 2, 4]
 */
export function parsePageRange(input: string, pageCount: number): number[] {
  const result: number[] = [];
  const parts = input
    .split(/[,;]/)
    .map((p) => p.trim())
    .filter((p) => p !== "");
  for (const part of parts) {
    const match = /^(\d*)\s*(-?)\s*(\d*)$/.exec(part);
    if (!match || (match[1] === "" && match[3] === "")) {
      throw new PageRangeError(`Invalid page range "${part}"`);
    }
    const [, from, dash, to] = match;
    const start = from === "" ? 1 : Number(from);
    const end = dash === "" ? start : to === "" ? pageCount : Number(to);
    for (const n of [start, end]) {
      if (n < 1 || n > pageCount) throw new PageRangeError(`Page ${n} does not exist`);
    }
    const step = end >= start ? 1 : -1;
    for (let n = start; n !== end + step; n += step) result.push(n - 1);
  }
  if (result.length === 0) throw new PageRangeError("No pages selected");
  return result;
}

/** Which pages an export or print job covers. */
export type PageSelection = "all" | "current" | "range";

/**
 * Turns a page selection into zero-based page indices.
 *
 * @param selection - All pages, the current page, or a typed range.
 * @param range - Range text, used when `selection` is `range`.
 * @param current - Zero-based index of the current page.
 * @param pageCount - Number of pages.
 * @returns Page indices in output order.
 * @throws {PageRangeError} When the range text is invalid.
 */
export function resolvePages(
  selection: PageSelection,
  range: string,
  current: number,
  pageCount: number,
): number[] {
  if (selection === "current") return [current];
  if (selection === "range") return parsePageRange(range, pageCount);
  return Array.from({ length: pageCount }, (_, i) => i);
}
