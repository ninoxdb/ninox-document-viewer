import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { expect, test } from "./fixtures";

// Runs only on the phone-sized projects (see playwright.config.ts).
test.describe("mobile layout @mobile", () => {
  test.beforeEach(async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
  });

  test("starts with both sidebars closed so the page gets the whole screen", async ({
    viewer,
    page,
  }) => {
    await expect(viewer.topBarButton("Toggle left panel")).toHaveAttribute("aria-pressed", "false");
    await expect(viewer.topBarButton("Toggle right panel")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(viewer.leftPanel).toBeHidden();
    await expect(viewer.rightSidebar).toHaveCount(0);
    const viewport = page.viewportSize()!;
    const box = (await viewer.pageRegion(1).boundingBox())!;
    expect(box.width).toBeGreaterThan(viewport.width * 0.85);
    await expectNoSeriousA11yViolations(page);
  });

  test("the left drawer opens over the page and closes via the backdrop", async ({
    viewer,
    page,
  }) => {
    await viewer.topBarButton("Toggle left panel").click();
    await expect(viewer.leftPanel).toBeVisible();
    await expect(viewer.thumbnails).toHaveCount(3);
    const drawer = (await viewer.leftSidebar.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(drawer.width).toBeLessThan(viewport.width);
    // The page keeps its size: the drawer overlays it instead of pushing it aside.
    expect((await viewer.pageRegion(1).boundingBox())!.width).toBeGreaterThan(
      viewport.width * 0.85,
    );

    // Tap the dimmed area next to the drawer.
    await page.mouse.click(
      drawer.x + drawer.width + (viewport.width - drawer.x - drawer.width) / 2,
      drawer.y + drawer.height / 2,
    );
    await expect(viewer.leftPanel).toBeHidden();
    await expect(viewer.topBarButton("Toggle left panel")).toHaveAttribute("aria-pressed", "false");
  });

  test("choosing a page in the drawer navigates and closes the drawer", async ({ viewer }) => {
    await viewer.topBarButton("Toggle left panel").click();
    await viewer.thumbnail(3).click();
    await expect(viewer.leftPanel).toBeHidden();
    await expect(viewer.pageInput).toHaveValue("3");
  });

  test("the right panel opens as a bottom sheet", async ({ viewer, page }) => {
    await viewer.topBarButton("Toggle right panel").click();
    await expect(viewer.rightSidebar).toBeVisible();
    const sheet = (await viewer.rightSidebar.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(Math.round(sheet.width)).toBe(viewport.width);
    expect(Math.round(sheet.y + sheet.height)).toBeGreaterThanOrEqual(viewport.height - 2);
    expect(sheet.y).toBeGreaterThan(viewport.height * 0.3);
    await viewer.rightSidebar.getByRole("button", { name: "Close" }).click();
    await expect(viewer.rightSidebar).toHaveCount(0);
  });

  test("the toolbar is usable: draw with the pen and see the annotation", async ({ viewer }) => {
    await viewer.selectTool("Draw", "Pen");
    await viewer.dragOnPage(1, [
      [0.2, 0.3],
      [0.5, 0.35],
      [0.8, 0.3],
    ]);
    await viewer.expectAnnotationCount(1);
    await viewer.undoButton.click();
    await expect(viewer.commentCards).toHaveCount(0);
  });

  test("the delete toast's Undo and close buttons are big enough to tap", async ({ viewer }) => {
    await viewer.topBarButton("Toggle left panel").click();
    await viewer.pagesPanelButton("Delete page").click();
    await expect(viewer.thumbnails).toHaveCount(2);
    const toast = viewer.toast("Page 1 deleted");
    await expect(toast).toBeVisible();

    for (const name of ["Undo", "Close"]) {
      const box = (await toast.getByRole("button", { name }).boundingBox())!;
      expect(box.width, name).toBeGreaterThanOrEqual(44);
      expect(box.height, name).toBeGreaterThanOrEqual(44);
    }
    // One line (48 px); a toast squeezed to half the width wraps onto two.
    expect((await toast.boundingBox())!.height).toBeLessThan(60);
    await toast.getByRole("button", { name: "Undo" }).tap();
    await expect(viewer.thumbnails).toHaveCount(3);
  });

  test("search and zoom controls fit the screen", async ({ viewer, page }) => {
    await viewer.topBarButton("Search").click();
    const search = page.getByRole("search");
    await search.getByRole("searchbox", { name: "Search in document" }).fill("zebra");
    await expect(search.getByText("1 of 3")).toBeVisible();
    await expect(search).toBeInViewport({ ratio: 1 });
    await expect(viewer.statusButton("Zoom in")).toBeInViewport({ ratio: 1 });
    const start = await viewer.zoomPercent();
    await viewer.statusButton("Zoom in").click();
    await expect.poll(() => viewer.zoomPercent()).toBeGreaterThan(start);
  });
});
