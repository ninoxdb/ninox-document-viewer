import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { inspectPdf } from "./support/pdf";
import { expect, test } from "./fixtures";

test.describe("Word documents", () => {
  test.beforeEach(async ({ viewer, page }) => {
    await viewer.open(files.docx);
    await expect(page.getByText("Word document — read only")).toBeVisible();
    await expect(page.getByRole("button", { name: "Export as PDF" })).toBeEnabled();
  });

  test("renders the pages read-only", async ({ viewer, page }) => {
    await expect(page.getByText("Quarterly Widget Report")).toBeVisible();
    await expect(page.getByText("Units shipped per region (fictional figures):")).toBeAttached();
    await expect(page.getByText("Closing remarks for the synthetic report.")).toBeAttached();
    await expect(page.getByRole("table")).toBeAttached();
    // No PDF tools for Word documents.
    await expect(viewer.ribbonTab("Annotate")).toHaveCount(0);
    await expect(viewer.topBarButton("Search")).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
  });

  test("steps through the pages with the status bar", async ({ viewer, page }) => {
    await expect(viewer.pageCountLabel).toHaveText("/ 3");
    await expect(viewer.pageInput).toHaveValue("1");
    await expect(viewer.statusButton("Previous page")).toBeDisabled();

    await viewer.statusButton("Next page").click();
    await expect(viewer.pageInput).toHaveValue("2");
    await viewer.statusButton("Last page").click();
    await expect(viewer.pageInput).toHaveValue("3");
    await expect(viewer.statusButton("Next page")).toBeDisabled();
    await expect(page.getByText("Closing remarks for the synthetic report.")).toBeInViewport();

    await viewer.pageInput.fill("1");
    await viewer.pageInput.press("Enter");
    await expect(viewer.pageInput).toHaveValue("1");
    await expect(page.getByText("Quarterly Widget Report")).toBeInViewport();
  });

  test("zooms the pages with the status bar", async ({ viewer, page }) => {
    const title = page.getByText("Quarterly Widget Report");
    const width = async () => (await title.boundingBox())!.width;

    await viewer.zoomSelect.selectOption("1");
    await expect.poll(() => viewer.zoomPercent()).toBe(100);
    const atHundred = await width();
    await viewer.zoomSelect.selectOption("2");
    await expect.poll(() => viewer.zoomPercent()).toBe(200);
    await expect.poll(async () => (await width()) / atHundred).toBeCloseTo(2, 1);

    await viewer.statusButton("Zoom out").click();
    await expect.poll(() => viewer.zoomPercent()).toBeLessThan(200);

    await viewer.zoomSelect.selectOption("fit-page");
    await expect(viewer.zoomSelect).toHaveValue("fit-page");
    await expect(viewer.zoomSelect.locator("option:checked")).toContainText("Fit page");
    await viewer.zoomSelect.selectOption("fit-width");
    await expect(viewer.zoomSelect).toHaveValue("fit-width");
    await expect.poll(() => viewer.zoomPercent()).toBeGreaterThan(100);
  });

  test("exports the document as PDF", async ({ viewer, page }) => {
    const { download, bytes } = await viewer.download(() =>
      page.getByRole("button", { name: "Export as PDF" }).click(),
    );
    expect(download.suggestedFilename()).toBe("sample.pdf");
    const summary = await inspectPdf(bytes);
    expect(summary.pageCount).toBe(3);
    expect(summary.sizes[0]).toEqual({ width: 595, height: 842 });
  });

  test("the save button also exports a PDF", async ({ viewer }) => {
    const { download } = await viewer.download(() => viewer.saveButton.click());
    expect(download.suggestedFilename()).toBe("sample.pdf");
  });

  test("opens the document as PDF for annotating", async ({ viewer, page }) => {
    await page.getByRole("button", { name: "Annotate as PDF" }).click();
    await expect(viewer.pageRegion(1)).toBeVisible();
    await expect(viewer.pageCountLabel).toHaveText("/ 3");
    await expect(viewer.topBar.getByText("sample.pdf")).toBeVisible();
    await viewer.selectTool("Draw", "Rectangle");
    await viewer.dragOnPage(1, [
      [0.2, 0.2],
      [0.4, 0.3],
    ]);
    await viewer.expectAnnotationCount(1);
  });
});
