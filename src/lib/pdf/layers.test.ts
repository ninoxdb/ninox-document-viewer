import { describe, expect, it } from "vitest";
import {
  describeLayers,
  isLayerVisible,
  layerChanges,
  layerIds,
  type LayerGroup,
  type PdfJsGroupEntry,
} from "./layers";

const entry = (overrides: Partial<PdfJsGroupEntry> = {}): PdfJsGroupEntry => ({
  name: "Layer",
  visible: true,
  rbGroups: [],
  ...overrides,
});

const group = (overrides: Partial<LayerGroup> = {}): LayerGroup => ({
  id: "1R",
  name: "Layer",
  defaultVisible: true,
  exclusiveWith: [],
  ...overrides,
});

describe("describeLayers", () => {
  it("returns null for a PDF without layers", () => {
    expect(describeLayers("s", "a.pdf", null, [])).toBeNull();
  });

  it("reads names, default visibility and the order", () => {
    const result = describeLayers(
      "s",
      "a.pdf",
      ["2R", "1R"],
      [
        ["1R", entry({ name: "Grid" })],
        ["2R", entry({ name: "Labels", visible: false })],
      ],
    );

    expect(result).toEqual({
      sourceKey: "s",
      fileName: "a.pdf",
      groups: [
        { id: "1R", name: "Grid", defaultVisible: true, exclusiveWith: [] },
        { id: "2R", name: "Labels", defaultVisible: false, exclusiveWith: [] },
      ],
      tree: [
        { kind: "layer", id: "2R" },
        { kind: "layer", id: "1R" },
      ],
    });
  });

  it("nests labelled entries and keeps unnamed labels", () => {
    const result = describeLayers(
      "s",
      "a.pdf",
      [{ name: "Floor 1", order: ["1R", { name: null, order: ["2R"] }] }],
      [
        ["1R", entry()],
        ["2R", entry()],
      ],
    );

    expect(result?.tree).toEqual([
      {
        kind: "label",
        name: "Floor 1",
        children: [
          { kind: "layer", id: "1R" },
          { kind: "label", name: null, children: [{ kind: "layer", id: "2R" }] },
        ],
      },
    ]);
  });

  it("drops unknown ids, empty labels and malformed entries", () => {
    const result = describeLayers(
      "s",
      "a.pdf",
      ["9R", { name: "Empty", order: ["8R"] }, 42, null, { name: 1, order: [] }, "1R"],
      [["1R", entry()]],
    );

    expect(result?.tree).toEqual([{ kind: "layer", id: "1R" }]);
  });

  it("appends groups the order leaves out, and lists all groups without an order", () => {
    const entries: Array<[string, PdfJsGroupEntry]> = [
      ["1R", entry()],
      ["2R", entry()],
    ];

    expect(describeLayers("s", "a.pdf", ["2R"], entries)?.tree).toEqual([
      { kind: "layer", id: "2R" },
      { kind: "layer", id: "1R" },
    ]);
    expect(describeLayers("s", "a.pdf", null, entries)?.tree).toEqual([
      { kind: "layer", id: "1R" },
      { kind: "layer", id: "2R" },
    ]);
  });

  it("uses the id as name for unnamed groups", () => {
    expect(
      describeLayers("s", "a.pdf", null, [["3R", entry({ name: null })]])?.groups[0].name,
    ).toBe("3R");
  });

  it("collects radio-button peers without the group itself", () => {
    const rb = new Set(["1R", "2R", "3R"]);
    const result = describeLayers("s", "a.pdf", null, [
      ["1R", entry({ rbGroups: [rb, new Set(["1R", "4R"])] })],
      ["2R", entry({ rbGroups: [rb] })],
    ]);

    expect(result?.groups[0].exclusiveWith).toEqual(["2R", "3R", "4R"]);
    expect(result?.groups[1].exclusiveWith).toEqual(["1R", "3R"]);
  });
});

describe("layerIds", () => {
  it("returns an empty list for an empty tree", () => {
    expect(layerIds([])).toEqual([]);
  });

  it("lists ids depth first", () => {
    expect(
      layerIds([
        { kind: "label", name: "A", children: [{ kind: "layer", id: "1R" }] },
        { kind: "layer", id: "2R" },
      ]),
    ).toEqual(["1R", "2R"]);
  });
});

describe("isLayerVisible", () => {
  it("uses the default without overrides", () => {
    expect(isLayerVisible(group({ defaultVisible: false }), undefined)).toBe(false);
    expect(isLayerVisible(group(), {})).toBe(true);
  });

  it("prefers the user's choice", () => {
    expect(isLayerVisible(group(), { "1R": false })).toBe(false);
    expect(isLayerVisible(group({ defaultVisible: false }), { "1R": true })).toBe(true);
  });
});

describe("layerChanges", () => {
  it("hides only the toggled layer", () => {
    expect(layerChanges(group({ exclusiveWith: ["2R"] }), false)).toEqual({ "1R": false });
  });

  it("hides radio-button peers when showing a layer", () => {
    expect(layerChanges(group({ exclusiveWith: ["2R", "3R"] }), true)).toEqual({
      "2R": false,
      "3R": false,
      "1R": true,
    });
  });
});
