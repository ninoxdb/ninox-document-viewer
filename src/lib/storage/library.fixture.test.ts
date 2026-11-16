/**
 * Spec L2: `tests/fixtures/library/signatures.v1.json` is shared with the host's server test, which
 * PUTs its `items`. The viewer must keep parsing it, so the server's copy of the item rules and
 * the viewer's `definitionSchema` cannot drift apart unnoticed.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseLibrary, sanitizeLibrary, serializeLibrary } from "./library";

const FIXTURE = resolve(import.meta.dirname, "../../../tests/fixtures/library/signatures.v1.json");
const json = readFileSync(FIXTURE, "utf8");

describe("shared signature library fixture (L2)", () => {
  it("parses with parseLibrary as a signatures library", () => {
    const items = parseLibrary("signatures", json);

    expect(items.map((item) => item.appearance.kind)).toEqual(["ink", "image"]);
  });

  it("is exactly what serializeLibrary produces for its items", () => {
    const items = parseLibrary("signatures", json);

    expect(json.trimEnd()).toBe(serializeLibrary("signatures", items));
  });

  it("keeps every item when read back from storage", () => {
    const { items } = JSON.parse(json) as { items: unknown[] };

    expect(sanitizeLibrary(items)).toHaveLength(items.length);
  });

  it("is rejected as a stamps library", () => {
    expect(() => parseLibrary("stamps", json)).toThrow(/signatures, not stamps/);
  });
});
