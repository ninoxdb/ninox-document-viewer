import { describe, expect, it } from "vitest";
import { OPEN_DELAY_MS, WARM_WINDOW_MS, placeTooltip, tooltipDelay } from "./tooltip";

const VIEWPORT = { width: 1000, height: 800 };
const TIP = { width: 100, height: 24 };

describe("placeTooltip", () => {
  it("centres the tooltip below the anchor", () => {
    const anchor = { left: 450, top: 100, width: 40, height: 30 };

    expect(placeTooltip(anchor, TIP, VIEWPORT)).toEqual({ left: 420, top: 136, side: "below" });
  });

  it("flips above the anchor when there is no room below", () => {
    const anchor = { left: 450, top: 760, width: 40, height: 30 };

    expect(placeTooltip(anchor, TIP, VIEWPORT)).toEqual({ left: 420, top: 730, side: "above" });
  });

  it("stays below when there is room on neither side but more below", () => {
    const anchor = { left: 450, top: 10, width: 40, height: 760 };

    expect(placeTooltip(anchor, TIP, VIEWPORT).side).toBe("below");
  });

  it("goes above when there is room on neither side but more above", () => {
    const anchor = { left: 450, top: 30, width: 40, height: 760 };

    expect(placeTooltip(anchor, TIP, VIEWPORT).side).toBe("above");
  });

  it("keeps the tooltip inside the left edge", () => {
    const anchor = { left: 0, top: 100, width: 20, height: 20 };

    expect(placeTooltip(anchor, TIP, VIEWPORT).left).toBe(8);
  });

  it("keeps the tooltip inside the right edge", () => {
    const anchor = { left: 980, top: 100, width: 20, height: 20 };

    expect(placeTooltip(anchor, TIP, VIEWPORT).left).toBe(892);
  });

  it("pins a tooltip wider than the viewport to the left margin", () => {
    const anchor = { left: 50, top: 100, width: 20, height: 20 };

    expect(placeTooltip(anchor, { width: 1200, height: 24 }, VIEWPORT).left).toBe(8);
  });

  it("never places the tooltip above the top of the viewport", () => {
    const anchor = { left: 450, top: 20, width: 40, height: 775 };

    expect(placeTooltip(anchor, TIP, VIEWPORT).top).toBeGreaterThanOrEqual(8);
  });
});

describe("tooltipDelay", () => {
  it("waits the open delay when no tooltip was shown before", () => {
    expect(tooltipDelay(10_000, null)).toBe(OPEN_DELAY_MS);
  });

  it("opens at once right after another tooltip closed", () => {
    expect(tooltipDelay(10_000, 10_000 - WARM_WINDOW_MS + 1)).toBe(0);
  });

  it("waits again once the warm window has passed", () => {
    expect(tooltipDelay(10_000, 10_000 - WARM_WINDOW_MS)).toBe(OPEN_DELAY_MS);
  });
});
