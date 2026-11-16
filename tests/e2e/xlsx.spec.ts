import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { inspectPdf } from "./support/pdf";
import { expect, test } from "./fixtures";

test.describe("Excel workbooks", () => {
  test.beforeEach(async ({ viewer, page }) => {
    await viewer.open(files.xlsx);
    await expect(page.getByText("Excel workbook — read only")).toBeVisible();
    await expect(page.getByRole("button", { name: "Export as PDF" })).toBeEnabled();
  });

  test("renders the visible sheets read-only with formatted values", async ({ viewer, page }) => {
    const summary = page.getByRole("table", { name: "Summary – 1/1" });
    await expect(summary.getByRole("cell", { name: "Quarterly Widget Sales" })).toBeVisible();
    await expect(summary.getByRole("cell", { name: "18,750.50 €" })).toBeVisible();
    await expect(summary.getByRole("cell", { name: "25.0%" })).toBeVisible();
    await expect(summary.getByRole("cell", { name: "2026-03-14" })).toBeVisible();
    await expect(summary.getByRole("cell", { name: "TRUE" })).toBeVisible();
    await expect(page.getByRole("table", { name: "Monthly Log – 3/3" })).toBeAttached();
    await expect(page.getByText("Widget batch 120")).toBeAttached();
    await expect(page.getByText("Archived synthetic note")).toHaveCount(0);
    // No PDF tools for workbooks.
    await expect(viewer.ribbonTab("Annotate")).toHaveCount(0);
    await expect(viewer.topBarButton("Search")).toHaveCount(0);
    // The red negatives come from the workbook's [Red] format (3.99:1), not from the viewer.
    await expectNoSeriousA11yViolations(page, { documentContent: ".nxdv-xlsx-page" });
  });

  test("shows short dates month first in American English", async ({ page }) => {
    const log = page.getByRole("table", { name: "Monthly Log – 1/3" });
    await expect(log.getByRole("cell", { name: "1/13/2026", exact: true })).toBeAttached();
  });

  test("shows negative numbers in the colour of their format", async ({ page }) => {
    const negative = page.getByRole("cell", { name: "-45" }).locator("div");
    await expect(negative).toHaveCSS("color", "rgb(255, 0, 0)");
  });

  test("jumps between worksheets with the sheet picker", async ({ viewer, page }) => {
    const picker = page.getByRole("combobox", { name: "Worksheet" });
    await expect(picker).toHaveValue("0");
    await expect(viewer.pageCountLabel).toHaveText("/ 4");

    await picker.selectOption({ label: "Monthly Log" });
    await expect(viewer.pageInput).toHaveValue("2");
    await expect(page.getByRole("cell", { name: "Widget batch 1", exact: true })).toBeInViewport();

    await viewer.statusButton("Previous page").click();
    await expect(viewer.pageInput).toHaveValue("1");
    await expect(picker).toHaveValue("0");
  });

  test("zooms the pages with the status bar", async ({ viewer, page }) => {
    const title = page.getByRole("cell", { name: "Quarterly Widget Sales" });
    const width = async () => (await title.boundingBox())!.width;

    await viewer.zoomSelect.selectOption("1");
    await expect.poll(() => viewer.zoomPercent()).toBe(100);
    const atHundred = await width();
    await viewer.zoomSelect.selectOption("2");
    await expect.poll(() => viewer.zoomPercent()).toBe(200);
    await expect.poll(async () => (await width()) / atHundred).toBeCloseTo(2, 1);
  });

  test("exports one PDF page per printed page at the sheet's paper size", async ({
    viewer,
    page,
  }) => {
    const { download, bytes } = await viewer.download(() =>
      page.getByRole("button", { name: "Export as PDF" }).click(),
    );
    expect(download.suggestedFilename()).toBe("sample.pdf");
    const summary = await inspectPdf(bytes);
    expect(summary.pageCount).toBe(4);
    expect(summary.sizes).toEqual([
      { width: 842, height: 595 },
      { width: 595, height: 842 },
      { width: 595, height: 842 },
      { width: 595, height: 842 },
    ]);
  });

  test("opens the workbook as PDF for annotating", async ({ viewer, page }) => {
    await page.getByRole("button", { name: "Annotate as PDF" }).click();
    await expect(viewer.pageRegion(1)).toBeVisible();
    await expect(viewer.pageCountLabel).toHaveText("/ 4");
    await expect(viewer.topBar.getByText("sample.pdf")).toBeVisible();
  });

  test("shows an error for a workbook that cannot be read", async ({ viewer, page }) => {
    await viewer.dropFiles(page.getByRole("main"), [
      {
        name: "broken.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        // ZIP signature, but not a workbook.
        buffer: Buffer.from("PK\u0003\u0004 synthetic broken archive"),
      },
    ]);
    await expect(page.getByRole("alert")).toContainText("not an Excel (.xlsx) workbook");
    await expect(page.getByRole("button", { name: "Export as PDF" })).toBeDisabled();
  });
});

test.describe("Excel workbooks in British English", () => {
  test.use({ locale: "en-GB" });

  test("shows short dates day first", async ({ viewer, page }) => {
    await viewer.open(files.xlsx);
    const log = page.getByRole("table", { name: "Monthly Log – 1/3" });
    await expect(log.getByRole("cell", { name: "13/01/2026", exact: true })).toBeAttached();
  });
});
