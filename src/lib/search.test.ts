import { describe, expect, it } from "vitest";
import { excerpt, findMatches, type SearchOptions } from "./search";

const loose: SearchOptions = { caseSensitive: false, wholeWord: false };

describe("findMatches", () => {
  it("finds every occurrence on every page in document order", () => {
    const pages = ["cat and cat", "no match", "a cat"];

    const matches = findMatches(pages, "cat", loose);

    expect(matches).toEqual([
      { pageIndex: 0, start: 0, end: 3 },
      { pageIndex: 0, start: 8, end: 11 },
      { pageIndex: 2, start: 2, end: 5 },
    ]);
  });

  it("returns no matches for an empty term", () => {
    expect(findMatches(["anything"], "", loose)).toEqual([]);
  });

  it("returns no matches for a whitespace-only term", () => {
    expect(findMatches(["a b"], "   \t", loose)).toEqual([]);
  });

  it("stops after the limit, across pages", () => {
    const pages = ["cat cat", "cat", "cat"];
    expect(findMatches(pages, "cat", loose, 3)).toEqual([
      { pageIndex: 0, start: 0, end: 3 },
      { pageIndex: 0, start: 4, end: 7 },
      { pageIndex: 1, start: 0, end: 3 },
    ]);
    expect(findMatches(pages, "cat", loose, 1)).toHaveLength(1);
    expect(findMatches(pages, "cat", loose)).toHaveLength(4);
  });

  it("returns no matches when there are no pages", () => {
    expect(findMatches([], "cat", loose)).toEqual([]);
  });

  it("ignores case by default", () => {
    const matches = findMatches(["Cat CAT cat"], "cAt", loose);

    expect(matches.map((m) => m.start)).toEqual([0, 4, 8]);
  });

  it("respects case when caseSensitive is set", () => {
    const matches = findMatches(["Cat CAT cat"], "Cat", { caseSensitive: true, wholeWord: false });

    expect(matches).toEqual([{ pageIndex: 0, start: 0, end: 3 }]);
  });

  it("matches any run of whitespace where the term has a space", () => {
    const text = "hello \n  world";

    const matches = findMatches([text], "hello world", loose);

    expect(matches).toEqual([{ pageIndex: 0, start: 0, end: text.length }]);
  });

  it("trims the term before searching", () => {
    expect(findMatches(["a cat"], "  cat  ", loose)).toEqual([{ pageIndex: 0, start: 2, end: 5 }]);
  });

  it("treats regular expression characters literally", () => {
    const matches = findMatches(["cost (1.5$) or 105$"], "(1.5$)", loose);

    expect(matches).toEqual([{ pageIndex: 0, start: 5, end: 11 }]);
  });

  it("skips matches inside words when wholeWord is set", () => {
    const options: SearchOptions = { caseSensitive: false, wholeWord: true };

    const matches = findMatches(["cat concat cats cat_1 Käte cat"], "cat", options);

    expect(matches.map((m) => m.start)).toEqual([0, 27]);
  });

  it("accepts whole-word matches next to punctuation and text edges", () => {
    const options: SearchOptions = { caseSensitive: false, wholeWord: true };

    const matches = findMatches(["(cat), cat."], "cat", options);

    expect(matches.map((m) => m.start)).toEqual([1, 7]);
  });

  it("treats letters with diacritics as word characters", () => {
    const options: SearchOptions = { caseSensitive: false, wholeWord: true };

    expect(findMatches(["äcat"], "cat", options)).toEqual([]);
  });
});

describe("excerpt", () => {
  it("returns the text around the match with ellipses when cut", () => {
    const text = "0123456789MATCH0123456789";

    const result = excerpt(text, { start: 10, end: 15 }, 3);

    expect(result).toEqual({ before: "…789", hit: "MATCH", after: "012…" });
  });

  it("omits ellipses when the context reaches both text edges", () => {
    const result = excerpt("ab MATCH cd", { start: 3, end: 8 });

    expect(result).toEqual({ before: "ab ", hit: "MATCH", after: " cd" });
  });

  it("squashes whitespace runs into single spaces", () => {
    const result = excerpt("a\n\n b\tMATCH\r\nc", { start: 6, end: 11 });

    expect(result).toEqual({ before: "a b ", hit: "MATCH", after: " c" });
  });

  it("returns empty context for a zero context size", () => {
    const result = excerpt("xxMATCHxx", { start: 2, end: 7 }, 0);

    expect(result).toEqual({ before: "…", hit: "MATCH", after: "…" });
  });

  it("returns empty parts for an empty match at the start of empty text", () => {
    expect(excerpt("", { start: 0, end: 0 })).toEqual({ before: "", hit: "", after: "" });
  });

  it("defaults to 30 characters of context", () => {
    const text = `${"b".repeat(40)}HIT${"a".repeat(40)}`;

    const result = excerpt(text, { start: 40, end: 43 });

    expect(result.before).toBe(`…${"b".repeat(30)}`);
    expect(result.after).toBe(`${"a".repeat(30)}…`);
  });
});
