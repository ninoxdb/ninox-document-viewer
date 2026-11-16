/** spec-live-check-2 L2-17: the new keys exist in en-US and de-DE with the specified wording. */
import { describe, expect, it } from "vitest";
import { CATALOGS } from "../translate";

const EXPECTED: Record<string, [en: string, de: string]> = {
  showOptions: ["Show options", "Optionen anzeigen"],
  searchFields: ["Search fields", "Felder durchsuchen"],
  filter: ["Filter", "Filter"],
  deselectAll: ["Deselect all", "Alle abwählen"],
  types: ["Types", "Typen"],
  authors: ["Authors", "Autoren"],
  noMatchingFields: ["No matching fields", "Keine passenden Felder"],
  noMatchingComments: ["No comments match the filter", "Keine Kommentare entsprechen dem Filter"],
};

describe.each(Object.entries(EXPECTED))("key %s", (key, [en, de]) => {
  it("reads as specified in en-US", () => {
    expect((CATALOGS["en-US"] as Record<string, unknown>)[key]).toBe(en);
  });

  it("reads as specified in de-DE", () => {
    expect((CATALOGS["de-DE"] as Record<string, unknown>)[key]).toBe(de);
  });
});

describe("existing keys the spec reuses", () => {
  it("keeps selectAll and author in en-US", () => {
    expect(CATALOGS["en-US"].selectAll).toBe("Select all");
    expect(CATALOGS["en-US"].author).toBe("Author");
  });
});
