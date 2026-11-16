import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { inspectPdf } from "./support/pdf";
import { expect, test } from "./fixtures";

test.describe("PowerPoint presentations", () => {
  test.beforeEach(async ({ viewer, page }) => {
    await viewer.open(files.pptx);
    await expect(page.getByText("PowerPoint presentation — read only")).toBeVisible();
    await expect(page.getByRole("button", { name: "Export as PDF" })).toBeEnabled();
  });

  test("renders the slides read-only", async ({ viewer, page }) => {
    await expect(page.getByText("Quarterly Widget Review")).toBeVisible();
    await expect(page.getByText("Units shipped per region")).toBeAttached();
    await expect(page.getByText("Fictional figures")).toBeAttached();
    await expect(page.getByText("Closing remarks for the synthetic presentation.")).toBeAttached();
    // No PDF tools for presentations.
    await expect(viewer.ribbonTab("Annotate")).toHaveCount(0);
    await expect(viewer.topBarButton("Search")).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
  });

  test("steps through the slides with the status bar", async ({ viewer, page }) => {
    await expect(viewer.pageCountLabel).toHaveText("/ 3");
    await expect(viewer.pageInput).toHaveValue("1");
    await expect(viewer.statusButton("Previous page")).toBeDisabled();

    await viewer.statusButton("Next page").click();
    await expect(viewer.pageInput).toHaveValue("2");
    await viewer.statusButton("Last page").click();
    await expect(viewer.pageInput).toHaveValue("3");
    await expect(viewer.statusButton("Next page")).toBeDisabled();
    await expect(
      page.getByText("Closing remarks for the synthetic presentation."),
    ).toBeInViewport();

    await viewer.pageInput.fill("1");
    await viewer.pageInput.press("Enter");
    await expect(viewer.pageInput).toHaveValue("1");
    await expect(page.getByText("Quarterly Widget Review")).toBeInViewport();
  });

  test("zooms the slides with the status bar", async ({ viewer, page }) => {
    // The picture has a fixed size; text width can shift when a fallback font swaps in.
    const picture = page.getByRole("img", { name: "Image" }).first();
    const width = async () => (await picture.boundingBox())!.width;

    await viewer.zoomSelect.selectOption("1");
    await expect.poll(() => viewer.zoomPercent()).toBe(100);
    const atHundred = await width();
    await viewer.zoomSelect.selectOption("2");
    await expect.poll(() => viewer.zoomPercent()).toBe(200);
    await expect.poll(async () => (await width()) / atHundred).toBeCloseTo(2, 1);

    await viewer.zoomSelect.selectOption("fit-page");
    await expect(viewer.zoomSelect).toHaveValue("fit-page");
    await expect.poll(() => viewer.zoomPercent()).toBeLessThan(200);
  });

  test("exports the presentation as PDF with one slide-sized page per slide", async ({
    viewer,
    page,
  }) => {
    const { download, bytes } = await viewer.download(() =>
      page.getByRole("button", { name: "Export as PDF" }).click(),
    );
    expect(download.suggestedFilename()).toBe("sample.pdf");
    const summary = await inspectPdf(bytes);
    expect(summary.pageCount).toBe(3);
    expect(summary.sizes).toEqual([
      { width: 960, height: 540 },
      { width: 960, height: 540 },
      { width: 960, height: 540 },
    ]);
  });

  test("the save button also exports a PDF", async ({ viewer }) => {
    const { download } = await viewer.download(() => viewer.saveButton.click());
    expect(download.suggestedFilename()).toBe("sample.pdf");
  });

  test("opens the presentation as PDF for annotating", async ({ viewer, page }) => {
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

  test("shows an error for a presentation that cannot be read", async ({ viewer, page }) => {
    await viewer.dropFiles(page.getByRole("main"), [
      {
        name: "broken.pptx",
        mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        // ZIP signature, but not a presentation.
        buffer: Buffer.from("PK\u0003\u0004 synthetic broken archive"),
      },
    ]);
    await expect(page.getByRole("alert")).toContainText("not a PowerPoint (.pptx) presentation");
    await expect(page.getByRole("button", { name: "Export as PDF" })).toBeDisabled();
  });
});
