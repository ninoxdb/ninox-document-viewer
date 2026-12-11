import { describe, expect, it } from "vitest";
import {
  makeImageAppearance,
  makeInkAppearance,
  makeLibraryItem,
  makeTextAppearance,
} from "../../../tests/fixtures/libraryFactories";
import {
  LibraryFormatError,
  mergeLibrary,
  parseLibrary,
  sanitizeLibrary,
  serializeLibrary,
} from "./library";

const libraryFile = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    format: "ninoxdocumentviewer-library",
    version: 1,
    kind: "stamps",
    items: [],
    ...overrides,
  });

describe("LibraryFormatError", () => {
  it("is an Error with its own name and the given message", () => {
    const error = new LibraryFormatError("broken");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("LibraryFormatError");
    expect(error.message).toBe("broken");
  });
});

describe("serializeLibrary", () => {
  it("writes format, version, kind and items as pretty-printed JSON", () => {
    const item = makeLibraryItem();

    const json = serializeLibrary("signatures", [item]);

    expect(JSON.parse(json)).toEqual({
      format: "ninoxdocumentviewer-library",
      version: 1,
      kind: "signatures",
      items: [item],
    });
    expect(json).toContain('\n  "format"');
  });

  it("writes an empty item list", () => {
    const json = serializeLibrary("stamps", []);

    expect(JSON.parse(json)).toMatchObject({ kind: "stamps", items: [] });
  });
});

describe("parseLibrary", () => {
  it("round-trips items of every appearance kind", () => {
    const items = [
      makeLibraryItem({ appearance: makeTextAppearance() }),
      makeLibraryItem({ appearance: makeImageAppearance() }),
      makeLibraryItem({ appearance: makeInkAppearance() }),
    ];

    const parsed = parseLibrary("stamps", serializeLibrary("stamps", items));

    expect(parsed).toEqual(items);
  });

  it("returns an empty list for a library without items", () => {
    const parsed = parseLibrary("signatures", serializeLibrary("signatures", []));

    expect(parsed).toEqual([]);
  });

  it("drops unknown properties of items", () => {
    const item = makeLibraryItem();
    const json = libraryFile({ items: [{ ...item, extra: "ignored" }] });

    const [parsed] = parseLibrary("stamps", json);

    expect(parsed).toEqual(item);
  });

  it("accepts the maximum of 500 items", () => {
    const items = Array.from({ length: 500 }, () => makeLibraryItem());

    const parsed = parseLibrary("stamps", serializeLibrary("stamps", items));

    expect(parsed).toHaveLength(500);
  });

  it("rejects more than 500 items", () => {
    const items = Array.from({ length: 501 }, () => makeLibraryItem());

    const parse = () => parseLibrary("stamps", serializeLibrary("stamps", items));

    expect(parse).toThrow(LibraryFormatError);
  });

  it("rejects text that is not JSON", () => {
    const parse = () => parseLibrary("stamps", "{not json");

    expect(parse).toThrow(new LibraryFormatError("The file is not valid JSON."));
  });

  it("rejects an empty string", () => {
    const parse = () => parseLibrary("stamps", "");

    expect(parse).toThrow("The file is not valid JSON.");
  });

  it.each([
    ["another format", { format: "other-app" }],
    ["another version", { version: 2 }],
    ["an unknown kind", { kind: "fonts" }],
    ["missing items", { items: undefined }],
  ])("rejects a file with %s", (_label, overrides) => {
    const parse = () => parseLibrary("stamps", libraryFile(overrides));

    expect(parse).toThrow("The file is not an NinoxDocumentViewer library.");
  });

  it("rejects JSON null", () => {
    const parse = () => parseLibrary("stamps", "null");

    expect(parse).toThrow("The file is not an NinoxDocumentViewer library.");
  });

  it("rejects a library of the other kind", () => {
    const json = serializeLibrary("signatures", [makeLibraryItem()]);

    const parse = () => parseLibrary("stamps", json);

    expect(parse).toThrow("The file contains signatures, not stamps.");
  });

  it.each([
    ["an empty id", makeLibraryItem({ id: "" })],
    ["an empty text label", makeLibraryItem({ appearance: makeTextAppearance({ label: "" }) })],
    ["an invalid colour", makeLibraryItem({ appearance: makeTextAppearance({ color: "red" }) })],
    [
      "a non-image data URL",
      makeLibraryItem({ appearance: makeImageAppearance("data:text/html;base64,PGI+") }),
    ],
    ["a zero stroke width", makeLibraryItem({ appearance: makeInkAppearance({ strokeWidth: 0 }) })],
  ])("rejects an item with %s", (_label, item) => {
    const parse = () => parseLibrary("stamps", serializeLibrary("stamps", [item]));

    expect(parse).toThrow(LibraryFormatError);
  });
});

describe("sanitizeLibrary", () => {
  it("drops WebP images, which the PDF exporter cannot embed", () => {
    const webp = makeLibraryItem({
      appearance: makeImageAppearance("data:image/webp;base64,UklGRg=="),
    });

    const sanitized = sanitizeLibrary([webp]);

    expect(sanitized).toEqual([]);
  });

  it("keeps valid items", () => {
    const items = [makeLibraryItem(), makeLibraryItem({ appearance: makeInkAppearance() })];

    const sanitized = sanitizeLibrary(items);

    expect(sanitized).toEqual(items);
  });

  it("drops invalid entries and keeps the valid ones in order", () => {
    const first = makeLibraryItem();
    const last = makeLibraryItem();
    const stored = [first, null, "item", makeLibraryItem({ id: "" }), last];

    const sanitized = sanitizeLibrary(stored);

    expect(sanitized).toEqual([first, last]);
  });

  it("returns an empty list for an empty array", () => {
    expect(sanitizeLibrary([])).toEqual([]);
  });

  it.each([undefined, null, "items", 3, { items: [] }])(
    "returns an empty list for the non-array value %j",
    (stored) => {
      expect(sanitizeLibrary(stored)).toEqual([]);
    },
  );
});

describe("mergeLibrary", () => {
  it("replaces items with a known id in place and appends new ones", () => {
    const kept = makeLibraryItem();
    const replaced = makeLibraryItem();
    const update = makeLibraryItem({ id: replaced.id, name: "Updated" });
    const added = makeLibraryItem();

    const merged = mergeLibrary([replaced, kept], [added, update]);

    expect(merged).toEqual([update, kept, added]);
  });

  it("returns the incoming items when the collection is empty", () => {
    const incoming = [makeLibraryItem(), makeLibraryItem()];

    const merged = mergeLibrary([], incoming);

    expect(merged).toEqual(incoming);
  });

  it("returns the current items when nothing is imported", () => {
    const current = [makeLibraryItem()];

    const merged = mergeLibrary(current, []);

    expect(merged).toEqual(current);
  });

  it("does not modify its inputs", () => {
    const current = [makeLibraryItem()];
    const incoming = [makeLibraryItem({ id: current[0].id, name: "Updated" })];
    const before = structuredClone(current);

    mergeLibrary(current, incoming);

    expect(current).toEqual(before);
  });
});
