import { files } from "./support/files";
import { expect, test } from "./fixtures";
import type { PagePoint, ViewerPage } from "./pages/ViewerPage";

async function drawShape(
  viewer: ViewerPage,
  tool: string,
  from: PagePoint,
  to: PagePoint,
): Promise<void> {
  await viewer.selectTool("Draw", tool);
  await viewer.dragOnPage(1, [from, to]);
  // Tools go back to "Select" after one use unless "Keep tool active" is on.
  await expect(viewer.tool("Select")).toHaveAttribute("aria-pressed", "true");
}

test.describe("annotations", () => {
  test.beforeEach(async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
  });

  test("highlights text by dragging across it", async ({ viewer }) => {
    await viewer.selectTool("Annotate", "Highlight");
    const words = viewer.pageRegion(1).getByText("Highlight this sentence please");
    const box = (await words.boundingBox())!;
    const page = viewer.page;
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 10 });
    await page.mouse.up();

    await viewer.expectAnnotationCount(1);
    await expect(
      viewer.commentCards.first().getByText("Highlight this sentence please"),
    ).toBeVisible();
  });

  test("draws free-hand with the pen", async ({ viewer }) => {
    await viewer.selectTool("Draw", "Pen");
    await viewer.dragOnPage(1, [
      [0.2, 0.5],
      [0.3, 0.45],
      [0.4, 0.55],
      [0.5, 0.5],
    ]);
    await viewer.expectAnnotationCount(1);
  });

  test("draws a rectangle, an ellipse and an arrow", async ({ viewer }) => {
    await drawShape(viewer, "Rectangle", [0.2, 0.4], [0.4, 0.5]);
    await viewer.openRightTab("Properties");
    await expect(viewer.rightSidebar.getByText("Rectangle", { exact: true })).toBeVisible();

    await drawShape(viewer, "Ellipse", [0.5, 0.4], [0.7, 0.5]);
    await viewer.openRightTab("Properties");
    await expect(viewer.rightSidebar.getByText("Ellipse", { exact: true })).toBeVisible();

    await drawShape(viewer, "Arrow", [0.2, 0.7], [0.6, 0.75]);
    await viewer.openRightTab("Properties");
    await expect(viewer.rightSidebar.getByText("Arrow", { exact: true })).toBeVisible();
    await expect(viewer.rightSidebar.getByRole("combobox", { name: "End" })).toHaveValue(
      "OpenArrow",
    );

    await viewer.expectAnnotationCount(3);
  });

  test("a tiny drag does not create a shape", async ({ viewer }) => {
    await viewer.selectTool("Draw", "Rectangle");
    await viewer.dragOnPage(1, [
      [0.3, 0.5],
      [0.3005, 0.5005],
    ]);
    await viewer.expectAnnotationCount(0);
  });

  test("formats free text in the properties panel", async ({ viewer, page }) => {
    await viewer.selectTool("Annotate", "Text");
    await viewer.clickOnPage(1, [0.3, 0.4]);
    await page.keyboard.type("Formatted text");
    await page.keyboard.press("Escape");
    await viewer.clickOnPage(1, [0.32, 0.405]);
    await viewer.openRightTab("Properties");
    const panel = viewer.rightSidebar;
    await expect(panel.getByText("Free Text", { exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "Bold" }).click();
    await expect(panel.getByRole("button", { name: "Bold" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await panel.getByRole("button", { name: "Italic" }).click();
    await panel.getByRole("combobox", { name: "Font" }).selectOption("Times");
    await panel.getByRole("spinbutton", { name: "Size" }).fill("24");
    await panel.getByRole("radio", { name: "Center" }).click();
    await panel
      .getByRole("group", { name: "Text color" })
      .getByRole("button", { name: "#2563EB" })
      .click();
    await expect(panel.getByRole("combobox", { name: "Font" })).toHaveValue("Times");
    await expect(panel.getByRole("spinbutton", { name: "Size" })).toHaveValue("24");
    await expect(panel.getByRole("radio", { name: "Center" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(viewer.pageRegion(1).getByText("Formatted text")).toBeVisible();
  });

  test("draws a line and a polygon", async ({ viewer, page }) => {
    await drawShape(viewer, "Line", [0.2, 0.3], [0.6, 0.3]);
    await viewer.selectTool("Draw", "Polygon");
    await expect(
      page.getByText("Click to add points, double-click or Enter to finish."),
    ).toBeVisible();
    await viewer.clickOnPage(1, [0.2, 0.4]);
    await viewer.clickOnPage(1, [0.4, 0.4]);
    await viewer.clickOnPage(1, [0.3, 0.5]);
    await page.keyboard.press("Enter");
    await viewer.openRightTab("Properties");
    await expect(viewer.rightSidebar.getByText("Polygon", { exact: true })).toBeVisible();
    await viewer.expectAnnotationCount(2);
  });

  test("marks text with the marker, underline and strike-out tools", async ({ viewer }) => {
    await viewer.selectTool("Draw", "Highlighter");
    await viewer.dragOnPage(1, [
      [0.2, 0.6],
      [0.6, 0.6],
    ]);
    for (const tool of ["Underline", "Strike-out"]) {
      await viewer.selectTool("Annotate", tool);
      const words = viewer.pageRegion(1).getByText("The zebra crossing is on page one.");
      await words.scrollIntoViewIfNeeded();
      const box = (await words.boundingBox())!;
      await viewer.page.mouse.move(box.x + 2, box.y + box.height / 2);
      await viewer.page.mouse.down();
      await viewer.page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 10 });
      await viewer.page.mouse.up();
    }
    await viewer.expectAnnotationCount(3);
    await expect(viewer.commentCards.getByText("The zebra crossing is on page one.")).toHaveCount(
      2,
    );
  });

  test("inserts an image from a file", async ({ viewer, page }) => {
    await viewer.ribbonTab("Insert").click();
    await viewer.chooseFiles(() => viewer.tool("Image").click(), files.image);
    await expect(page.getByText("Click on the page to place it. Esc cancels.")).toBeVisible();
    await viewer.clickOnPage(1, [0.5, 0.4]);
    await viewer.openRightTab("Properties");
    await expect(viewer.rightSidebar.getByText("Stamp", { exact: true })).toBeVisible();
    await viewer.expectAnnotationCount(1);
  });

  test("adds free text by clicking and typing", async ({ viewer, page }) => {
    await viewer.selectTool("Annotate", "Text");
    await viewer.clickOnPage(1, [0.3, 0.6]);
    const editor = viewer.pageRegion(1).getByRole("textbox", { name: "Text" });
    await expect(editor).toBeFocused();
    await page.keyboard.type("Typed by the e2e suite");
    await page.keyboard.press("Escape");
    await expect(editor).toBeHidden();
    await expect(viewer.pageRegion(1).getByText("Typed by the e2e suite")).toBeVisible();
    await viewer.expectAnnotationCount(1);
  });

  test("an empty free text box is discarded", async ({ viewer, page }) => {
    await viewer.selectTool("Annotate", "Text");
    await viewer.clickOnPage(1, [0.3, 0.6]);
    await expect(viewer.pageRegion(1).getByRole("textbox", { name: "Text" })).toBeFocused();
    await page.keyboard.press("Escape");
    await viewer.expectAnnotationCount(0);
  });

  test("adds a sticky note with a comment", async ({ viewer, page }) => {
    await viewer.selectTool("Annotate", "Comment");
    await viewer.clickOnPage(1, [0.7, 0.3]);
    await expect(viewer.rightSidebar).toHaveAccessibleName("Comments");
    const text = viewer.commentCards.first().getByRole("textbox", { name: "Add a comment…" });
    await expect(text).toBeFocused();
    await page.keyboard.type("Please check this paragraph");
    await text.blur();
    await viewer.clickOnPage(1, [0.9, 0.9]);
    await expect(text).toHaveValue("Please check this paragraph");
    await expect(viewer.commentCards).toHaveCount(1);
  });

  test("the eraser removes a pen stroke", async ({ viewer }) => {
    await viewer.selectTool("Draw", "Pen");
    await viewer.dragOnPage(1, [
      [0.2, 0.5],
      [0.6, 0.5],
    ]);
    await viewer.expectAnnotationCount(1);
    await viewer.selectTool("Draw", "Eraser");
    // Many small steps, like a real pointer, so the eraser passes over the whole stroke.
    await viewer.dragOnPage(
      1,
      [
        [0.1, 0.5],
        [0.7, 0.5],
      ],
      { steps: 80 },
    );
    await expect(viewer.commentCards).toHaveCount(0);
    // Erasing is one undo step.
    await viewer.undoButton.click();
    await expect(viewer.commentCards).toHaveCount(1);
  });

  test("selects, moves and deletes an annotation", async ({ viewer, page }) => {
    await drawShape(viewer, "Rectangle", [0.2, 0.4], [0.4, 0.5]);
    // Click elsewhere to deselect, then select the rectangle with the select tool.
    await viewer.clickOnPage(1, [0.8, 0.9]);
    await expect(viewer.quickBar).toBeHidden();
    await viewer.clickOnPage(1, [0.3, 0.45]);
    await expect(viewer.quickBar).toBeVisible();
    const before = (await viewer.quickBar.boundingBox())!;

    await viewer.dragOnPage(1, [
      [0.3, 0.45],
      [0.35, 0.55],
    ]);
    const region = (await viewer.pageRegion(1).boundingBox())!;
    await expect
      .poll(async () =>
        Math.round(((await viewer.quickBar.boundingBox())!.x - before.x) / (region.width * 0.05)),
      )
      .toBe(1);
    await expect(viewer.undoButton).toBeEnabled();

    await page.keyboard.press("Delete");
    await expect(viewer.quickBar).toBeHidden();
    await viewer.expectAnnotationCount(0);
  });

  test("deletes an annotation from the quick action bar", async ({ viewer }) => {
    await drawShape(viewer, "Ellipse", [0.2, 0.4], [0.4, 0.5]);
    await viewer.quickBar.getByRole("button", { name: "Delete" }).click();
    await viewer.expectAnnotationCount(0);
  });

  test("undo and redo annotation changes", async ({ viewer }) => {
    await expect(viewer.undoButton).toBeDisabled();
    await drawShape(viewer, "Rectangle", [0.2, 0.4], [0.4, 0.5]);
    await drawShape(viewer, "Ellipse", [0.5, 0.4], [0.7, 0.5]);
    await viewer.expectAnnotationCount(2);
    await viewer.undoButton.click();
    await expect(viewer.commentCards).toHaveCount(1);
    await viewer.undoButton.click();
    await expect(viewer.commentCards).toHaveCount(0);
    await expect(viewer.undoButton).toBeDisabled();
    await viewer.redoButton.click();
    await expect(viewer.commentCards).toHaveCount(1);
    await viewer.redoButton.click();
    await expect(viewer.commentCards).toHaveCount(2);
    await expect(viewer.redoButton).toBeDisabled();
  });

  test("keeps the tool active when requested", async ({ viewer }) => {
    await viewer.selectTool("Draw", "Rectangle");
    await viewer.tool("Keep tool active").click();
    await viewer.dragOnPage(1, [
      [0.2, 0.4],
      [0.3, 0.5],
    ]);
    await viewer.dragOnPage(1, [
      [0.5, 0.4],
      [0.6, 0.5],
    ]);
    await expect(viewer.tool("Rectangle")).toHaveAttribute("aria-pressed", "true");
    await viewer.expectAnnotationCount(2);
  });

  test("changes the colour of a selected annotation in the properties panel", async ({
    viewer,
  }) => {
    await drawShape(viewer, "Rectangle", [0.2, 0.4], [0.4, 0.5]);
    await viewer.openRightTab("Properties");
    const colors = viewer.rightSidebar.getByRole("group", { name: "Color" });
    await expect(colors.getByRole("button", { name: "#E44234" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await colors.getByRole("button", { name: "#2563EB" }).click();
    await expect(colors.getByRole("button", { name: "#2563EB" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(viewer.quickBar.getByRole("button", { name: "Color #2563EB" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // The change is stored on the annotation, not just shown in the panel.
    await viewer.clickOnPage(1, [0.8, 0.9]);
    await viewer.clickOnPage(1, [0.3, 0.45]);
    await expect(colors.getByRole("button", { name: "#2563EB" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await viewer.undoButton.click();
    await viewer.clickOnPage(1, [0.3, 0.45]);
    await expect(colors.getByRole("button", { name: "#E44234" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("changes the colour with the quick action bar", async ({ viewer }) => {
    await drawShape(viewer, "Ellipse", [0.2, 0.4], [0.4, 0.5]);
    await viewer.quickBar.getByRole("button", { name: "Color #22C55E" }).click();
    await expect(viewer.quickBar.getByRole("button", { name: "Color #22C55E" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("the style of the active tool applies to new annotations", async ({ viewer }) => {
    await viewer.selectTool("Draw", "Rectangle");
    await viewer.openRightTab("Properties");
    await expect(viewer.rightSidebar.getByText("Rectangle", { exact: true })).toBeVisible();
    await viewer.rightSidebar
      .getByRole("group", { name: "Color" })
      .getByRole("button", { name: "#7C3AED" })
      .click();
    await viewer.dragOnPage(1, [
      [0.2, 0.4],
      [0.4, 0.5],
    ]);
    await expect(viewer.quickBar.getByRole("button", { name: "Color #7C3AED" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

test.describe("existing annotations", () => {
  test("imports the annotations of a PDF and hides and shows them", async ({ viewer }) => {
    await viewer.openDocument(files.annotated, 1);
    await viewer.expectAnnotationCount(5);
    const freeText = viewer.pageRegion(1).getByText("Synthetic free text");
    await expect(freeText).toBeVisible();

    await viewer.ribbonTab("View").click();
    await viewer.tool("Hide annotations").click();
    await expect(viewer.tool("Show annotations")).toHaveAttribute("aria-pressed", "true");
    await expect(freeText).toBeHidden();

    await viewer.tool("Show annotations").click();
    await expect(viewer.tool("Hide annotations")).toHaveAttribute("aria-pressed", "false");
    await expect(freeText).toBeVisible();
  });
});
