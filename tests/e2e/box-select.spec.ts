/**
 * spec AP1.1 in a real browser: with the Select tool, a drag that starts in the page
 * margin or between text lines draws a selection box and selects the annotations it touches,
 * while a drag that starts on text keeps selecting text (the text layer covers the whole page, so
 * only the glyph rectangles count as "on text").
 *
 * The text fixture has lines at PDF y 760, 712 and 664 on an 842 pt page (x from 72 pt): page
 * fraction y 0.18 is the gap between the second and third line, x 0.03 the left margin.
 */
import { files } from "./support/files";
import { expect, test } from "./fixtures";
import type { PagePoint, ViewerPage } from "./pages/ViewerPage";

async function drawRectangle(viewer: ViewerPage, from: PagePoint, to: PagePoint) {
  await viewer.selectTool("Draw", "Rectangle");
  await viewer.dragOnPage(1, [from, to]);
  await expect(viewer.tool("Select")).toHaveAttribute("aria-pressed", "true");
}

const selectedText = (viewer: ViewerPage) =>
  viewer.page.evaluate(() => window.getSelection()?.toString() ?? "");

test.describe("box selection", () => {
  test.beforeEach(async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await drawRectangle(viewer, [0.2, 0.3], [0.35, 0.4]);
    await drawRectangle(viewer, [0.5, 0.3], [0.65, 0.4]);
    await viewer.page.keyboard.press("Escape");
    await viewer.expectAnnotationCount(2);
    await viewer.openRightTab("Properties");
  });

  test("a drag in the page margin draws a box and selects the annotations it touches", async ({
    viewer,
  }) => {
    await viewer.dragOnPage(1, [
      [0.03, 0.25],
      [0.4, 0.35],
      [0.7, 0.45],
    ]);

    await expect(viewer.rightSidebar.getByText("2 annotations")).toBeVisible();
    expect(await selectedText(viewer)).toBe("");
  });

  test("a drag that starts between text lines draws a box, not a text selection", async ({
    viewer,
  }) => {
    await viewer.dragOnPage(1, [
      [0.3, 0.18],
      [0.4, 0.3],
      [0.7, 0.45],
    ]);

    await expect(viewer.rightSidebar.getByText("2 annotations")).toBeVisible();
    expect(await selectedText(viewer)).toBe("");
  });

  test("a box touching one annotation selects only that one", async ({ viewer }) => {
    await viewer.dragOnPage(1, [
      [0.03, 0.25],
      [0.25, 0.35],
    ]);

    await expect(viewer.rightSidebar.getByText("Rectangle", { exact: true })).toBeVisible();
    await expect(viewer.rightSidebar.getByText(/annotations$/)).toHaveCount(0);
  });

  test("a drag that starts on text selects text and draws no box (guard)", async ({ viewer }) => {
    const words = viewer.pageRegion(1).getByText("Highlight this sentence please");
    // Firefox scrolls the page while the rectangles are drawn, which can leave the first line
    // under the ribbon; the drag must start on the text, not on whatever covers it.
    await words.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const box = (await words.boundingBox())!;
    const page = viewer.page;
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 10 });
    await page.mouse.up();

    expect(await selectedText(viewer)).toContain("Highlight");
    await expect(viewer.rightSidebar.getByText(/annotations?$/)).toHaveCount(0);
  });
});
