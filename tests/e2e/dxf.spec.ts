import { DXF_EXTENTS, DXF_LAYERS } from "../fixtures/dxf";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { inspectPdf } from "./support/pdf";
import { expect, test } from "./fixtures";
import type { PagePoint } from "./pages/ViewerPage";
import type { Page } from "@playwright/test";

/** A3 landscape in whole points, as pdf.js rounds page sizes. */
const A3_LANDSCAPE = { width: 1191, height: 842 };

/** Where the centre of the filled blue square (300, 100) lands on the exported A3 page. */
function blueSquareOnPage(): PagePoint {
  const pageWidth = 1190.55;
  const margin = 28.35;
  const { minX, maxX, minY, maxY } = DXF_EXTENTS;
  const scale = Math.min(
    (pageWidth - 2 * margin) / (maxX - minX),
    (841.89 - 2 * margin) / (maxY - minY),
  );
  const x = pageWidth / 2 + (300 - (minX + maxX) / 2) * scale;
  const y = 841.89 / 2 - (100 - (minY + maxY) / 2) * scale;
  return [x / pageWidth, y / 841.89];
}

const isBlue = ([r, g, b]: number[]) => b > 180 && r < 90 && g < 90;
const isWhite = ([r, g, b]: number[]) => r > 240 && g > 240 && b > 240;

/** The CI runner's headless Firefox has no WebGL, which drawings need. */
async function lacksWebGl(page: Page, browserName: string): Promise<boolean> {
  if (browserName !== "firefox") return false; // Chromium and WebKit must have it.
  return page.evaluate(() => document.createElement("canvas").getContext("webgl") === null);
}

test.describe("DXF drawings without WebGL", () => {
  test("explains that the browser cannot show drawings", async ({ viewer, page, browserName }) => {
    test.skip(!(await lacksWebGl(page, browserName)), "Only runs where WebGL is missing");
    await viewer.open(files.dxf);
    await expect(page.getByRole("alert")).toHaveText(
      "This browser cannot show drawings because WebGL is not available.",
    );
  });
});

test.describe("DXF drawings", () => {
  test.beforeEach(async ({ viewer, page, browserName }) => {
    test.skip(await lacksWebGl(page, browserName), "Needs WebGL, see the test above");
    await viewer.open(files.dxf);
    await expect(page.getByText("DXF drawing — read only")).toBeVisible();
    await expect(page.getByRole("button", { name: "Export as PDF" })).toBeEnabled();
  });

  test("shows the drawing read-only with its layers", async ({ viewer, page }) => {
    const layers = page.getByRole("region", { name: "Layers" });
    await expect(layers.getByRole("checkbox", { name: DXF_LAYERS.walls.name })).toBeChecked();
    await expect(layers.getByRole("checkbox", { name: DXF_LAYERS.labels.name })).toBeChecked();
    await expect(page.locator(".nxdv-dxf-canvas canvas")).toBeVisible();
    await expect(viewer.ribbonTab("Annotate")).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
  });

  test("exports the visible layers as one A3 page", async ({ viewer, page }) => {
    const { download, bytes } = await viewer.download(() =>
      page.getByRole("button", { name: "Export as PDF" }).click(),
    );
    expect(download.suggestedFilename()).toBe("drawing.pdf");
    const summary = await inspectPdf(bytes);
    expect(summary.sizes).toEqual([A3_LANDSCAPE]);
  });

  test("opens the drawing as PDF for annotating, with the layers it shows", async ({
    viewer,
    page,
  }) => {
    await page.getByRole("button", { name: "Annotate as PDF" }).click();
    await expect(viewer.pageRegion(1)).toBeVisible();
    await expect.poll(async () => isBlue(await viewer.pagePixel(1, blueSquareOnPage()))).toBe(true);
  });

  test("leaves hidden layers out of the PDF", async ({ viewer, page }) => {
    await page
      .getByRole("region", { name: "Layers" })
      .getByRole("checkbox", { name: DXF_LAYERS.labels.name })
      .uncheck();
    await page.getByRole("button", { name: "Annotate as PDF" }).click();
    await expect(viewer.pageRegion(1)).toBeVisible();
    await expect
      .poll(async () => isWhite(await viewer.pagePixel(1, blueSquareOnPage())))
      .toBe(true);
  });

  test("prints the drawing", async ({ viewer, page }) => {
    await viewer.topBarButton("Print").click();
    await expect
      .poll(() => page.evaluate(() => (window.__printCalls ?? []).map((c) => c.images)))
      .toEqual([1]);
  });
});

test.describe("DWG drawings", () => {
  test("explains that DWG is not supported", async ({ viewer }) => {
    await viewer.open(files.dwg);
    await expect(viewer.errorAlert).toContainText("DWG is not supported");
  });

  test("lists DXF on the start screen", async ({ viewer }) => {
    await expect(viewer.page.getByRole("definition").filter({ hasText: /^\.dxf$/ })).toBeVisible();
  });
});
