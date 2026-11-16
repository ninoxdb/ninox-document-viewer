import { files } from "./support/files";
import { expect, test } from "./fixtures";

test.describe("navigation and zoom", () => {
  test.beforeEach(async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
  });

  test("jumps to a page typed into the page field", async ({ viewer }) => {
    await viewer.pageInput.fill("3");
    await viewer.pageInput.press("Enter");
    await expect(viewer.pageInput).toHaveValue("3");
    await expect(viewer.pageRegion(3)).toBeInViewport();
  });

  test("ignores an invalid page number and clamps out-of-range numbers", async ({ viewer }) => {
    await viewer.pageInput.fill("abc");
    await viewer.pageInput.press("Enter");
    await expect(viewer.pageInput).toHaveValue("1");
    await viewer.pageInput.fill("99");
    await viewer.pageInput.press("Enter");
    await expect(viewer.pageInput).toHaveValue("3");
  });

  test("steps through pages with next, previous, first and last", async ({ viewer }) => {
    const previous = viewer.statusButton("Previous page");
    const next = viewer.statusButton("Next page");
    await expect(previous).toBeDisabled();
    await next.click();
    await expect(viewer.pageInput).toHaveValue("2");
    await next.click();
    await expect(viewer.pageInput).toHaveValue("3");
    await expect(next).toBeDisabled();
    await previous.click();
    await expect(viewer.pageInput).toHaveValue("2");
    await viewer.statusButton("First page").click();
    await expect(viewer.pageInput).toHaveValue("1");
    await viewer.statusButton("Last page").click();
    await expect(viewer.pageInput).toHaveValue("3");
    await expect(viewer.pageRegion(3)).toBeInViewport();
  });

  test("zooms in and out with the buttons", async ({ viewer }) => {
    const start = await viewer.zoomPercent();
    const width = (await viewer.pageRegion(1).boundingBox())!.width;
    await viewer.statusButton("Zoom in").click();
    await expect.poll(() => viewer.zoomPercent()).toBeGreaterThan(start);
    await expect
      .poll(async () => (await viewer.pageRegion(1).boundingBox())!.width)
      .toBeGreaterThan(width);
    await viewer.statusButton("Zoom out").click();
    await viewer.statusButton("Zoom out").click();
    await expect.poll(() => viewer.zoomPercent()).toBeLessThan(start);
  });

  test("applies preset zoom levels and fit modes", async ({ viewer, page }) => {
    await viewer.zoomSelect.selectOption("2");
    await expect.poll(() => viewer.zoomPercent()).toBe(200);
    // An A4 page is 595.28 pt wide; at 200 % that is 1191 CSS pixels.
    await expect
      .poll(async () => Math.round((await viewer.pageRegion(1).boundingBox())!.width))
      .toBe(1191);

    await viewer.zoomSelect.selectOption("fit-page");
    await expect(viewer.zoomSelect).toHaveValue("fit-page");
    await expect(viewer.zoomSelect.locator("option:checked")).toContainText("Fit page");
    // The whole page fits into the viewport.
    await expect(viewer.pageRegion(1)).toBeInViewport({ ratio: 0.99 });

    await viewer.zoomSelect.selectOption("fit-width");
    await expect(viewer.zoomSelect).toHaveValue("fit-width");
    const viewport = page.viewportSize()!;
    await expect
      .poll(async () => (await viewer.pageRegion(1).boundingBox())!.width)
      .toBeGreaterThan(viewport.width * 0.4);
  });

  test("zooms with Ctrl + mouse wheel over the page", async ({ viewer, page }) => {
    const start = await viewer.zoomPercent();
    const box = (await viewer.pageRegion(1).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 100);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -300);
    await page.keyboard.up("Control");
    await expect.poll(() => viewer.zoomPercent()).toBeGreaterThan(start);
  });

  test("the hand tool moves a zoomed page around", async ({ viewer, page }) => {
    await viewer.zoomSelect.selectOption("3");
    await expect.poll(() => viewer.zoomPercent()).toBe(300);
    await viewer.ribbonTab("View").click();
    await viewer.tool("Pan").click();
    const before = (await viewer.pageRegion(1).boundingBox())!;
    const viewport = page.viewportSize()!;
    const x = viewport.width / 2;
    const y = viewport.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 150, y + 150, { steps: 6 });
    await page.mouse.up();
    // The page follows the pointer (up to rounding of the scroll position).
    const after = (await viewer.pageRegion(1).boundingBox())!;
    expect(Math.abs(after.x - before.x - 150)).toBeLessThan(3);
    expect(Math.abs(after.y - before.y - 150)).toBeLessThan(3);
  });
});
