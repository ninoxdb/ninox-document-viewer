import { describe, expect, it } from "vitest";
import { buildScrollAnchors, mapScrollPosition, type ScrollAnchor } from "./scrollSync";

describe("buildScrollAnchors", () => {
  it("adds the start and end of both panes around the measured points", () => {
    const anchors = buildScrollAnchors([{ source: 100, preview: 300 }], 500, 900);

    expect(anchors).toEqual([
      { source: 0, preview: 0 },
      { source: 100, preview: 300 },
      { source: 500, preview: 900 },
    ]);
  });

  it("sorts points by their source position", () => {
    const anchors = buildScrollAnchors(
      [
        { source: 200, preview: 400 },
        { source: 100, preview: 300 },
      ],
      500,
      900,
    );

    expect(anchors.map((a) => a.source)).toEqual([0, 100, 200, 500]);
  });

  it("drops points that do not move forward in both panes", () => {
    const anchors = buildScrollAnchors(
      [
        { source: 100, preview: 300 },
        { source: 150, preview: 300 },
        { source: 150, preview: 350 },
        { source: 200, preview: 250 },
      ],
      500,
      900,
    );

    expect(anchors).toEqual([
      { source: 0, preview: 0 },
      { source: 100, preview: 300 },
      { source: 150, preview: 350 },
      { source: 500, preview: 900 },
    ]);
  });

  it("drops points at or beyond the end of either pane", () => {
    const anchors = buildScrollAnchors(
      [
        { source: 100, preview: 900 },
        { source: 500, preview: 400 },
      ],
      500,
      900,
    );

    expect(anchors).toEqual([
      { source: 0, preview: 0 },
      { source: 500, preview: 900 },
    ]);
  });

  it("drops a point at the start", () => {
    expect(buildScrollAnchors([{ source: 0, preview: 0 }], 500, 900)).toHaveLength(2);
  });

  it("returns only the start when a pane cannot scroll", () => {
    expect(buildScrollAnchors([{ source: 100, preview: 300 }], 0, 900)).toEqual([
      { source: 0, preview: 0 },
    ]);
  });
});

describe("mapScrollPosition", () => {
  const anchors: ScrollAnchor[] = [
    { source: 0, preview: 0 },
    { source: 100, preview: 300 },
    { source: 500, preview: 900 },
  ];

  it("maps an anchor exactly", () => {
    expect(mapScrollPosition(anchors, "source", 100)).toBe(300);
  });

  it("interpolates between anchors", () => {
    expect(mapScrollPosition(anchors, "source", 300)).toBe(600);
  });

  it("maps from the preview to the source", () => {
    expect(mapScrollPosition(anchors, "preview", 150)).toBe(50);
  });

  it("clamps positions before the start", () => {
    expect(mapScrollPosition(anchors, "source", -20)).toBe(0);
  });

  it("clamps positions after the end", () => {
    expect(mapScrollPosition(anchors, "preview", 2000)).toBe(500);
  });

  it("returns 0 when only the start anchor exists", () => {
    expect(mapScrollPosition([{ source: 0, preview: 0 }], "source", 50)).toBe(0);
  });

  it("returns 0 without anchors", () => {
    expect(mapScrollPosition([], "source", 50)).toBe(0);
  });
});
