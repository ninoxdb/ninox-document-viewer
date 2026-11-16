import { describe, expect, it } from "vitest";
import { cssColor, drawingPage } from "./layout";

const OPTIONS = { dpi: 72, maxPixels: 100_000 };

describe("drawingPage", () => {
  it("uses A3 landscape for a wide drawing and centres it", () => {
    const page = drawingPage({ minX: 10, maxX: 30, minY: 0, maxY: 10 }, OPTIONS);

    expect(page.widthPt).toBe(1190.55);
    expect(page.heightPt).toBe(841.89);
    expect(page.centerX).toBe(20);
    expect(page.centerY).toBe(5);
  });

  it("uses A3 portrait for a tall drawing", () => {
    const page = drawingPage({ minX: 0, maxX: 10, minY: 0, maxY: 30 }, OPTIONS);

    expect(page.widthPt).toBe(841.89);
    expect(page.heightPt).toBe(1190.55);
  });

  it("fits the limiting side inside the 10 mm margin", () => {
    // 2:1 drawing on a 1190.55 × 841.89 page: the width limits.
    const page = drawingPage({ minX: 0, maxX: 200, minY: 0, maxY: 100 }, OPTIONS);

    const scale = page.widthPt / page.viewWidth;
    expect(200 * scale).toBeCloseTo(1190.55 - 2 * 28.35);
    expect(100 * scale).toBeLessThan(841.89 - 2 * 28.35);
  });

  it("lets the height limit a nearly square drawing", () => {
    const page = drawingPage({ minX: 0, maxX: 100, minY: 0, maxY: 99 }, OPTIONS);

    expect(99 * (page.widthPt / page.viewWidth)).toBeCloseTo(841.89 - 2 * 28.35);
  });

  it("sizes the image from the resolution", () => {
    const page = drawingPage(
      { minX: 0, maxX: 2, minY: 0, maxY: 1 },
      { dpi: 144, maxPixels: 10_000 },
    );

    expect(page.pixelWidth).toBe(Math.floor(1190.55 * 2));
    expect(page.pixelHeight).toBe(Math.floor(841.89 * 2));
  });

  it("caps the image at the renderer's size limit", () => {
    const page = drawingPage({ minX: 0, maxX: 2, minY: 0, maxY: 1 }, { dpi: 600, maxPixels: 4096 });

    expect(page.pixelWidth).toBe(4096);
    expect(page.pixelHeight).toBe(Math.floor(841.89 * (4096 / 1190.55)));
  });

  it("handles a horizontal line without height", () => {
    const page = drawingPage({ minX: 0, maxX: 50, minY: 5, maxY: 5 }, OPTIONS);

    expect(page.widthPt).toBe(1190.55);
    expect(Number.isFinite(page.viewWidth)).toBe(true);
    expect(page.viewWidth).toBeGreaterThan(50);
  });

  it("handles a single point", () => {
    const page = drawingPage({ minX: 3, maxX: 3, minY: 4, maxY: 4 }, OPTIONS);

    expect(page.centerX).toBe(3);
    expect(page.centerY).toBe(4);
    expect(page.viewWidth).toBeGreaterThan(0);
  });

  it("treats inverted bounds as empty", () => {
    const page = drawingPage({ minX: 10, maxX: 0, minY: 10, maxY: 0 }, OPTIONS);

    expect(page.viewWidth).toBeGreaterThan(0);
  });

  it("never returns an image smaller than one pixel", () => {
    const page = drawingPage({ minX: 0, maxX: 1, minY: 0, maxY: 1 }, { dpi: 72, maxPixels: 0 });

    expect(page.pixelWidth).toBe(1);
    expect(page.pixelHeight).toBe(1);
  });
});

describe("cssColor", () => {
  it("formats an RGB value as hex", () => {
    expect(cssColor(0xff8000)).toBe("#ff8000");
  });

  it("pads small values", () => {
    expect(cssColor(0)).toBe("#000000");
    expect(cssColor(0x0000ff)).toBe("#0000ff");
  });

  it("ignores bits above 24", () => {
    expect(cssColor(0x1ffffff)).toBe("#ffffff");
  });
});
