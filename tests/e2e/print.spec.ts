import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { expect, test, type PrintCall } from "./fixtures";
import type { Page } from "@playwright/test";

/** print() calls recorded by the stub installed in tests/e2e/fixtures.ts. */
function printCalls(page: Page): Promise<PrintCall[]> {
  return page.evaluate(() => window.__printCalls ?? []);
}

test.describe("print", () => {
  test("renders all pages and starts the browser's print", async ({ viewer, page }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.topBarButton("Print").click();
    const dialog = viewer.dialog("Print");
    await expect(dialog).toBeVisible();
    await expectNoSeriousA11yViolations(page, "dialog[open]");
    await expect(dialog.getByRole("radio", { name: "All pages" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await dialog.getByRole("radio", { name: "Landscape" }).click();
    await dialog.getByRole("button", { name: "Print", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(() => printCalls(page))
      .toEqual([
        {
          images: 3,
          imagesLoaded: true,
          textLength: 0,
          pageSize: "landscape",
          firstImageWidth: "",
        },
      ]);
  });

  test("prints only the current page at actual size", async ({ viewer, page }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.goToPage(2);
    await viewer.topBarButton("Print").click();
    const dialog = viewer.dialog("Print");
    await dialog.getByRole("radio", { name: "Current page" }).click();
    await dialog.getByRole("radio", { name: "Exclude" }).click();
    await dialog.getByRole("radio", { name: "Actual size" }).click();
    await dialog.getByRole("button", { name: "Print", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => (await printCalls(page)).map((c) => [c.images, c.pageSize]))
      .toEqual([[1, "auto"]]);
    // A4 width in inches: 595.28 pt / 72 = 8.27 in (browsers round the inline style differently).
    const width = (await printCalls(page))[0].firstImageWidth;
    expect(width).toMatch(/in$/);
    expect(Number.parseFloat(width)).toBeCloseTo(595.28 / 72, 3);
  });

  test("rejects an invalid page range and does not print", async ({ viewer, page }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.topBarButton("Print").click();
    const dialog = viewer.dialog("Print");
    await dialog.getByRole("radio", { name: "Range" }).click();
    await dialog.getByRole("textbox", { name: "Range" }).fill("7");
    await dialog.getByRole("button", { name: "Print", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("Page 7 does not exist");
    expect(await printCalls(page)).toEqual([]);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });

  test("prints an image", async ({ viewer, page }) => {
    await viewer.openDocument(files.image, 1);
    await viewer.topBarButton("Print").click();
    await viewer.dialog("Print").getByRole("button", { name: "Print", exact: true }).click();
    await expect.poll(async () => (await printCalls(page)).map((c) => c.images)).toEqual([1]);
  });

  test("prints a Markdown file as rendered HTML", async ({ viewer, page }) => {
    await viewer.open(files.markdown);
    await expect(page.getByRole("article", { name: "Markdown preview" })).toBeVisible();
    await viewer.topBarButton("Print").click();
    await expect
      .poll(async () => {
        const calls = await printCalls(page);
        return calls.length === 1 && calls[0].images === 0 && calls[0].textLength > 50;
      })
      .toBe(true);
  });

  test("prints a presentation as HTML with charts as images, one slide per sheet", async ({
    viewer,
    page,
  }) => {
    await viewer.open(files.pptx);
    await expect(page.getByRole("button", { name: "Export as PDF" })).toBeEnabled();
    await viewer.topBarButton("Print").click();
    await expect
      .poll(async () => {
        const calls = await printCalls(page);
        // The picture on slide 1 and the chart canvas on slide 3.
        return calls.length === 1 && calls[0].images === 2 && calls[0].textLength > 100;
      })
      .toBe(true);
    expect((await printCalls(page))[0].pageSize).toBe("960pt");
  });

  test("prints a workbook as HTML, one page per sheet page", async ({ viewer, page }) => {
    await viewer.open(files.xlsx);
    await expect(page.getByRole("button", { name: "Export as PDF" })).toBeEnabled();
    await viewer.topBarButton("Print").click();
    await expect
      .poll(async () => {
        const calls = await printCalls(page);
        return calls.length === 1 && calls[0].images === 0 && calls[0].textLength > 1000;
      })
      .toBe(true);
  });

  test("prints a Word document as HTML", async ({ viewer, page }) => {
    await viewer.open(files.docx);
    await expect(page.getByRole("button", { name: "Export as PDF" })).toBeEnabled();
    await viewer.topBarButton("Print").click();
    await expect
      .poll(async () => {
        const calls = await printCalls(page);
        return calls.length === 1 && calls[0].textLength > 100;
      })
      .toBe(true);
  });
});
