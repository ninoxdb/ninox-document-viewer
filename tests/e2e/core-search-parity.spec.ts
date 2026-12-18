/**
 * Parity T3-02: the headless core's search boxes match the viewer's within 1 pt. The viewer
 * draws its boxes from the pdf.js text layer in Chromium; the core, in Node on the same machine,
 * measures the same system fonts with `@napi-rs/canvas`. Zoom 100 % and 150 %: below 100 % the
 * browser's whole-pixel rounding moves the viewer's own boxes by more than 1 pt.
 */
import { readFileSync } from "node:fs";
import { openDocument } from "../../src/core";
import { files } from "./support/files";
import { expect, test } from "./fixtures";

type Box = [number, number, number, number];

/** Boxes of the core's quads, [left, bottom, right, top] in PDF user space. */
function quadBoxes(quads: number[]): Box[] {
  const boxes: Box[] = [];
  for (let i = 0; i < quads.length; i += 8) {
    const xs = [quads[i], quads[i + 2], quads[i + 4], quads[i + 6]];
    const ys = [quads[i + 1], quads[i + 3], quads[i + 5], quads[i + 7]];
    boxes.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
  }
  return boxes;
}

for (const zoom of [1, 1.5]) {
  test(`core search boxes match the viewer's at ${zoom * 100} %`, async ({
    viewer,
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "The core measures fonts as Chromium lays them out");
    await viewer.openDocument(files.text, 3);
    const core = await openDocument(new Uint8Array(readFileSync(files.text)));
    const pageSize = { width: core.model.pages[0].width, height: core.model.pages[0].height };
    const expected = (await core.search("synthetic report")).matches
      .filter((m) => m.pageIndex === 0)
      .flatMap((m) => quadBoxes(m.quadPoints));
    await core.close();
    expect(expected.length).toBeGreaterThan(0);

    await viewer.zoomSelect.selectOption(String(zoom));
    await viewer.topBarButton("Search").click();
    await page.getByRole("searchbox", { name: "Search in document" }).fill("synthetic report");
    const region = viewer.pageRegion(1);
    const marks = region.locator(".ndv-search-layer span");
    await expect(marks).toHaveCount(expected.length);
    const actual = await marks.evaluateAll((spans, size) => {
      const layer = spans[0].parentElement!.getBoundingClientRect();
      const scale = layer.width / size.width;
      return spans.map((span) => {
        const r = span.getBoundingClientRect();
        // The marks are drawn 1 px larger on each side than the box.
        const left = (r.left - layer.left + 1) / scale;
        const top = (r.top - layer.top + 1) / scale;
        const right = (r.right - layer.left - 1) / scale;
        const bottom = (r.bottom - layer.top - 1) / scale;
        return [left, size.height - bottom, right, size.height - top] as Box;
      });
    }, pageSize);
    expected.forEach((box, i) =>
      box.forEach((value, j) =>
        expect(Math.abs(value - actual[i][j]), `box ${i}, edge ${j}`).toBeLessThanOrEqual(1),
      ),
    );
  });
}
