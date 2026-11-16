import { describe, expect, it } from "vitest";
import { canEdit, isOwnedBy } from "./ownership";

describe("isOwnedBy", () => {
  it("is true for the same author id even when the names differ", () => {
    expect(
      isOwnedBy(
        { author: "A. Berg", authorId: "u-anna" },
        { author: "Anna Berg", authorId: "u-anna" },
      ),
    ).toBe(true);
  });

  it("is false for a different author id even when the names are equal", () => {
    expect(
      isOwnedBy(
        { author: "Anna Berg", authorId: "u-other" },
        { author: "Anna Berg", authorId: "u-anna" },
      ),
    ).toBe(false);
  });

  it.each([
    ["the annotation", { author: "Anna Berg" }, { author: "Anna Berg", authorId: "u-anna" }],
    ["the viewer", { author: "Anna Berg", authorId: "u-anna" }, { author: "Anna Berg" }],
  ])("compares the author names when %s has no id", (_label, item, viewer) => {
    expect(isOwnedBy(item, viewer)).toBe(true);
    expect(isOwnedBy({ ...item, author: "Ben Kraus" }, viewer)).toBe(false);
  });

  it("treats everything as owned when the viewer has neither an author id nor a name", () => {
    expect(isOwnedBy({ author: "Ben Kraus", authorId: "u-ben" }, {})).toBe(true);
    expect(isOwnedBy({ author: "Ben Kraus" }, { author: "" })).toBe(true);
  });

  it("does not own another name's annotation when the viewer has only an id", () => {
    expect(isOwnedBy({ author: "Ben Kraus" }, { authorId: "u-anna" })).toBe(false);
  });
});

describe("canEdit (EF1: every writer may edit, only the lock blocks)", () => {
  const anna = { author: "Anna Berg", authorId: "u-anna" };
  const ben = { author: "Ben Kraus", authorId: "u-ben" };

  it("allows an unlocked annotation for its author", () => {
    expect(canEdit({ ...anna, locked: false }, anna)).toBe(true);
  });

  it("allows another user's unlocked annotation", () => {
    expect(canEdit({ ...anna, locked: false }, ben)).toBe(true);
  });

  it("allows another user's annotation when the names match but the ids differ", () => {
    expect(canEdit({ author: "Anna Berg", authorId: "u-other", locked: false }, anna)).toBe(true);
  });

  it.each([
    ["its author", anna],
    ["another user", ben],
    ["a viewer without identity", {}],
  ])("refuses a locked annotation for %s", (_label, viewer) => {
    expect(canEdit({ ...anna, locked: true }, viewer)).toBe(false);
  });
});
