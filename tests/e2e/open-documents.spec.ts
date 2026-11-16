import { readFileSync } from "node:fs";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { expect, test } from "./fixtures";

test.describe("opening documents", () => {
  test("start screen offers a file picker and samples without serious a11y violations", async ({
    viewer,
    page,
  }) => {
    await expect(viewer.openFileButton).toBeVisible();
    await expect(page.getByRole("heading", { name: "Try a sample" })).toBeVisible();
    // Not getByRole("region"): with it, Firefox crashes the page when axe runs on the same page.
    const formats = page.locator(".nxdv-formats");
    await expect(formats.getByText(".pdf", { exact: true })).toBeVisible();
    await expect(formats.getByText(".docx", { exact: true })).toBeVisible();
    await expect(formats.getByText(".pptx", { exact: true })).toBeVisible();
    await expect(formats.getByText(".xlsx", { exact: true })).toBeVisible();
    await expect(formats.getByText(/\.webp/)).toBeVisible();
    await expect(formats.getByText("Markdown", { exact: true })).toBeVisible();
    await expect(formats.getByText(".md, .markdown, .mdown")).toBeVisible();
    await expect(formats.getByText(".ts, .mts, .cts, .tsx")).toBeVisible();
    // No document yet: document actions are not offered.
    await expect(viewer.saveButton).toHaveCount(0);
    await expect(viewer.topBarButton("Print")).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
  });

  test("opens a PDF and shows its pages", async ({ viewer, page }) => {
    await viewer.openDocument(files.text, 3);
    await expect(viewer.topBar.getByText("text.pdf")).toBeVisible();
    await expect(viewer.pageInput).toHaveValue("1");
    await expect(page.getByText("Synthetic Report Page One")).toBeVisible();
    await expect(viewer.ribbonTab("Annotate")).toHaveAttribute("aria-selected", "true");
    await viewer.openLeftTab("Pages");
    await expect(viewer.thumbnails).toHaveCount(3);
  });

  test("loaded PDF has no serious a11y violations", async ({ viewer, page }) => {
    await viewer.openDocument(files.annotated, 1);
    await viewer.openRightTab("Comments");
    await expectNoSeriousA11yViolations(page);
  });

  test("opens a document dropped onto the viewer", async ({ viewer, page }) => {
    await viewer.dropFiles(page.getByRole("main"), [
      { name: "text.pdf", mimeType: "application/pdf", buffer: readFileSync(files.text) },
    ]);
    await expect(viewer.pageRegion(1)).toBeVisible();
    await expect(viewer.pageCountLabel).toHaveText("/ 3");
  });

  test("opens a PNG image as a single page", async ({ viewer }) => {
    await viewer.openDocument(files.image, 1);
    await expect(viewer.topBar.getByText("image.png")).toBeVisible();
    await expect(viewer.pageRegion(2)).toHaveCount(0);
  });

  test("opens a DOCX document read-only", async ({ viewer, page }) => {
    await viewer.open(files.docx);
    await expect(page.getByText("Word document — read only")).toBeVisible();
    await expect(page.getByText("Quarterly Widget Report")).toBeVisible();
  });

  test("opens a PPTX presentation read-only", async ({ viewer, page }) => {
    await viewer.open(files.pptx);
    await expect(page.getByText("PowerPoint presentation — read only")).toBeVisible();
    await expect(page.getByText("Quarterly Widget Review")).toBeVisible();
  });

  test("opens an XLSX workbook read-only", async ({ viewer, page }) => {
    await viewer.open(files.xlsx);
    await expect(page.getByText("Excel workbook — read only")).toBeVisible();
    await expect(page.getByText("Quarterly Widget Sales")).toBeVisible();
  });

  test("shows an error for an unsupported file and stays usable", async ({ viewer }) => {
    await viewer.open(files.unsupported);
    await expect(viewer.errorAlert).toContainText("Unsupported file type: unsupported.xyz");
    await viewer.openDocument(files.text, 3);
    await expect(viewer.errorAlert).toHaveCount(0);
  });

  test("an unsupported file while a document is open shows a toast and keeps the document", async ({
    viewer,
  }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.open(files.unsupported);
    await expect(viewer.toast("Unsupported file type: unsupported.xyz")).toBeVisible();
    await expect(viewer.pageCountLabel).toHaveText("/ 3");
  });

  test("opens a sample document", async ({ viewer, page }) => {
    // Serve the synthetic PDF instead of the real sample, so the test is independent of samples/.
    await page.route("**/samples/text.pdf", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/pdf",
        body: readFileSync(files.text),
      }),
    );
    await page.getByRole("button", { name: "text.pdf" }).click();
    await expect(viewer.pageRegion(1)).toBeVisible();
    await expect(viewer.pageCountLabel).toHaveText("/ 3");
  });

  test("shows an error when a sample cannot be fetched", async ({ viewer, page }) => {
    await page.route("**/samples/form.pdf", (route) =>
      route.fulfill({ status: 503, body: "unavailable" }),
    );
    await page.getByRole("button", { name: "form.pdf" }).click();
    await expect(viewer.errorAlert).toContainText("503");
    await expect(viewer.openFileButton).toBeEnabled();
  });

  test("shows an error when the network fails while fetching a sample", async ({
    viewer,
    page,
  }) => {
    await page.route("**/samples/annotated.pdf", (route) => route.abort("failed"));
    await page.getByRole("button", { name: "annotated.pdf" }).click();
    await expect(viewer.errorAlert).toBeVisible();
  });
});
