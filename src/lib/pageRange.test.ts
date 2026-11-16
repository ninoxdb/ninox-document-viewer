import { describe, expect, it } from "vitest";
import { PageRangeError, parsePageRange, resolvePages } from "./pageRange";

describe("PageRangeError", () => {
  it("is an Error with its own name and the given message", () => {
    const error = new PageRangeError("bad range");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("PageRangeError");
    expect(error.message).toBe("bad range");
  });
});

describe("parsePageRange", () => {
  it("converts ranges and single pages to zero-based indices", () => {
    expect(parsePageRange("1-3, 5", 10)).toEqual([0, 1, 2, 4]);
  });

  it("accepts semicolons as separators", () => {
    expect(parsePageRange("2;4", 5)).toEqual([1, 3]);
  });

  it("ignores empty parts and surrounding whitespace", () => {
    expect(parsePageRange(" , 2 ,, 3 , ", 5)).toEqual([1, 2]);
  });

  it("allows whitespace around the dash", () => {
    expect(parsePageRange("2 - 4", 5)).toEqual([1, 2, 3]);
  });

  it("starts an open-start range at page 1", () => {
    expect(parsePageRange("-3", 10)).toEqual([0, 1, 2]);
  });

  it("ends an open-end range at the last page", () => {
    expect(parsePageRange("8-", 10)).toEqual([7, 8, 9]);
  });

  it("runs backwards ranges in reverse order", () => {
    expect(parsePageRange("5-3", 10)).toEqual([4, 3, 2]);
  });

  it("keeps duplicates in the order given", () => {
    expect(parsePageRange("2, 1, 2", 3)).toEqual([1, 0, 1]);
  });

  it("accepts the first and last page as boundaries", () => {
    expect(parsePageRange("1, 4", 4)).toEqual([0, 3]);
  });

  it("throws for text that is not a range", () => {
    expect(() => parsePageRange("abc", 10)).toThrow(new PageRangeError('Invalid page range "abc"'));
  });

  it("throws for a lone dash", () => {
    expect(() => parsePageRange("-", 10)).toThrow('Invalid page range "-"');
  });

  it("throws for page zero", () => {
    expect(() => parsePageRange("0", 10)).toThrow(new PageRangeError("Page 0 does not exist"));
  });

  it("throws for a page beyond the page count", () => {
    expect(() => parsePageRange("2-11", 10)).toThrow("Page 11 does not exist");
  });

  it("throws when the document has no pages", () => {
    expect(() => parsePageRange("1", 0)).toThrow(PageRangeError);
  });

  it("throws for an empty input", () => {
    expect(() => parsePageRange("", 10)).toThrow(new PageRangeError("No pages selected"));
  });

  it("throws for input consisting only of separators", () => {
    expect(() => parsePageRange(" ,; ", 10)).toThrow("No pages selected");
  });
});

describe("resolvePages", () => {
  it("returns every page index in order for the all selection", () => {
    expect(resolvePages("all", "", 0, 3)).toEqual([0, 1, 2]);
  });

  it("returns an empty list for the all selection of an empty document", () => {
    expect(resolvePages("all", "", 0, 0)).toEqual([]);
  });

  it("ignores the range text for the all selection", () => {
    expect(resolvePages("all", "not a range", 0, 2)).toEqual([0, 1]);
  });

  it("returns only the current page for the current selection", () => {
    expect(resolvePages("current", "1-3", 4, 10)).toEqual([4]);
  });

  it("parses the range text for the range selection", () => {
    expect(resolvePages("range", "3-1, 5", 0, 5)).toEqual([2, 1, 0, 4]);
  });

  it("throws a PageRangeError for invalid range text", () => {
    expect(() => resolvePages("range", "x", 0, 5)).toThrow(PageRangeError);
  });

  it("throws a PageRangeError for empty range text", () => {
    expect(() => resolvePages("range", "", 0, 5)).toThrow("No pages selected");
  });
});
