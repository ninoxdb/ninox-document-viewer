import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

async function drawRectangle(viewer: ViewerPage) {
  await viewer.selectTool("Draw", "Rectangle");
  await viewer.dragOnPage(1, [
    [0.2, 0.2],
    [0.4, 0.3],
  ]);
  await expect(viewer.quickBar).toBeVisible();
}

test.describe("keyboard shortcuts", () => {
  test.beforeEach(async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
  });

  test("Ctrl+F opens the search", async ({ page }) => {
    await page.keyboard.press("Control+f");
    await expect(page.getByRole("searchbox", { name: "Search in document" })).toBeFocused();
  });

  test("Ctrl+Z undoes and Ctrl+Y / Ctrl+Shift+Z redo", async ({ viewer, page }) => {
    await drawRectangle(viewer);
    await viewer.expectAnnotationCount(1);
    await page.keyboard.press("Control+z");
    await expect(viewer.commentCards).toHaveCount(0);
    await page.keyboard.press("Control+y");
    await expect(viewer.commentCards).toHaveCount(1);
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+Shift+z");
    await expect(viewer.commentCards).toHaveCount(1);
  });

  test("Delete removes the selected annotation", async ({ viewer, page }) => {
    await drawRectangle(viewer);
    await page.keyboard.press("Delete");
    await expect(viewer.quickBar).toBeHidden();
    await viewer.expectAnnotationCount(0);
  });

  test("Delete in a text field does not delete the selected annotation", async ({
    viewer,
    page,
  }) => {
    await drawRectangle(viewer);
    await viewer.openRightTab("Comments");
    const text = viewer.commentCards.first().getByRole("textbox", { name: "Add a comment…" });
    await text.fill("abc");
    await page.keyboard.press("Delete");
    await expect(viewer.commentCards).toHaveCount(1);
  });

  test("Escape clears the selection, then the tool", async ({ viewer, page }) => {
    await drawRectangle(viewer);
    await page.keyboard.press("Escape");
    await expect(viewer.quickBar).toBeHidden();
    await viewer.selectTool("Draw", "Pen");
    await page.keyboard.press("Escape");
    await expect(viewer.tool("Select")).toHaveAttribute("aria-pressed", "true");
  });

  test("arrow keys nudge the selected annotation", async ({ viewer, page }) => {
    await drawRectangle(viewer);
    const before = (await viewer.quickBar.boundingBox())!;
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+ArrowRight");
    await expect
      .poll(async () => (await viewer.quickBar.boundingBox())!.x)
      .toBeGreaterThan(before.x + 10);
  });

  test("Ctrl+S opens the export dialog and Ctrl+P the print dialog", async ({ viewer, page }) => {
    await page.keyboard.press("Control+s");
    await expect(viewer.dialog("Save as / Export")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer.dialog("Save as / Export")).toBeHidden();
    await page.keyboard.press("Control+p");
    await expect(viewer.dialog("Print")).toBeVisible();
  });

  test("Ctrl+O opens the file picker", async ({ viewer, page }) => {
    await viewer.chooseFiles(() => page.keyboard.press("Control+o"), files.annotated);
    await expect(viewer.topBar.getByText("annotated.pdf")).toBeVisible();
  });

  test("PageDown and PageUp change the page", async ({ viewer, page }) => {
    await page.keyboard.press("PageDown");
    await expect(viewer.pageInput).toHaveValue("2");
    await page.keyboard.press("PageDown");
    await expect(viewer.pageInput).toHaveValue("3");
    await page.keyboard.press("PageUp");
    await expect(viewer.pageInput).toHaveValue("2");
  });

  test("Ctrl+plus, Ctrl+minus and Ctrl+0 zoom", async ({ viewer, page }) => {
    const start = await viewer.zoomPercent();
    await page.keyboard.press("Control+=");
    await expect.poll(() => viewer.zoomPercent()).toBeGreaterThan(start);
    await page.keyboard.press("Control+-");
    await page.keyboard.press("Control+-");
    await expect.poll(() => viewer.zoomPercent()).toBeLessThan(start);
    await page.keyboard.press("Control+0");
    await expect(viewer.zoomSelect).toHaveValue("fit-width");
  });

  test("H and V switch between pan and select", async ({ viewer, page }) => {
    await viewer.ribbonTab("View").click();
    await page.keyboard.press("h");
    await expect(viewer.tool("Pan")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("v");
    await expect(viewer.tool("Select")).toHaveAttribute("aria-pressed", "true");
  });

  test("? lists the shortcuts", async ({ viewer, page }) => {
    await page.keyboard.press("?");
    const dialog = viewer.dialog("Keyboard shortcuts");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("rowheader", { name: "Ctrl/⌘ + F" })).toBeVisible();
    await expectNoSeriousA11yViolations(page, "dialog[open]");
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
  });
});
