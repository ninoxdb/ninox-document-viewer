import { describe, expect, it } from "vitest";
import { mentionQuery, mentionsName, splitMentions } from "./mentions";

describe("mentionsName", () => {
  it.each([
    ["at the end of the text", "Please check @Anna Berg"],
    ["followed by a space", "@Anna Berg see above"],
    ["followed by punctuation", "Thanks @Anna Berg, looks good"],
    ["on a later line", "First line\n@Anna Berg."],
  ])("finds the mention %s", (_label, text) => {
    expect(mentionsName(text, "Anna Berg")).toBe(true);
  });

  it.each([
    ["a longer name", "Ask @Anna Bergmann about it"],
    ["a name continued by an accented letter", "Ask @Anna Bergé about it"],
    ["a name continued by a digit", "Ask @Anna Berg2 about it"],
    ["only the first name", "Hi @Anna, see above"],
    ["the name without @", "Anna Berg wrote this"],
  ])("does not match %s", (_label, text) => {
    expect(mentionsName(text, "Anna Berg")).toBe(false);
  });

  it("treats characters of the name literally", () => {
    expect(mentionsName("cc @Dr. A (QA) today", "Dr. A (QA)")).toBe(true);
    expect(mentionsName("cc @Dr! A (QA) today", "Dr. A (QA)")).toBe(false);
  });

  it("matches nothing for an empty name", () => {
    expect(mentionsName("meet @ noon", "")).toBe(false);
  });
});

describe("splitMentions", () => {
  it("puts the mentions of known names at odd indices", () => {
    expect(splitMentions("Hi @Anna Berg, ask @Ben.", ["Anna Berg", "Ben"])).toEqual([
      "Hi ",
      "@Anna Berg",
      ", ask ",
      "@Ben",
      ".",
    ]);
  });

  it("does not split a longer name that starts with a known one", () => {
    expect(splitMentions("Ask @Anna Bergmann", ["Anna Berg"])).toEqual(["Ask @Anna Bergmann"]);
  });

  it("returns the whole text without names", () => {
    expect(splitMentions("Hi @Anna", ["", ""])).toEqual(["Hi @Anna"]);
  });
});

describe("mentionQuery", () => {
  it("returns the @ position and the text typed after it", () => {
    expect(mentionQuery("Hi @Ca", 6)).toEqual({ start: 3, query: "Ca" });
  });

  it("finds an @ at the start and an empty query", () => {
    expect(mentionQuery("@", 1)).toEqual({ start: 0, query: "" });
  });

  it("ignores text after the caret", () => {
    expect(mentionQuery("@an more", 3)).toEqual({ start: 0, query: "an" });
  });

  it.each([
    ["an e-mail address", "mail a@b", 8],
    ["no @", "Hello", 5],
    ["an @ on an earlier line", "@Anna\nnext", 10],
  ])("returns null for %s", (_label, text, caret) => {
    expect(mentionQuery(text, caret)).toBeNull();
  });
});
