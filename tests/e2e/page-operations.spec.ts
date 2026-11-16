import { readFileSync } from "node:fs";
import { files } from "./support/files";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

const TITLES = [
  "Synthetic Report Page One",
  "Synthetic Report Page Two",
  "Synthetic Report Page Three",
];

/** Asserts the order of the text PDF's pages by the heading drawn on each. */
async function expectPageOrder(viewer: ViewerPage, titles: string[]) {
  await expect(viewer.pageCountLabel).toHaveText(`/ ${titles.length}`);
  for (const [i, title] of titles.entries()) {
    await viewer.goToPage(i + 1);
    await expect(viewer.pageRegion(i + 1).getByText(title)).toBeVisible();
  }
}

test.describe("page operations", () => {
  test.beforeEach(async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.openLeftTab("Pages");
    await expect(viewer.thumbnails).toHaveCount(3);
  });

  test("rotates the current page clockwise and counter-clockwise", async ({ viewer }) => {
    const portrait = (await viewer.pageRegion(1).boundingBox())!;
    expect(portrait.height).toBeGreaterThan(portrait.width);
    await viewer.pagesPanelButton("Rotate clockwise").click();
    await expect
      .poll(async () => {
        const box = (await viewer.pageRegion(1).boundingBox())!;
        return box.width > box.height;
      })
      .toBe(true);
    await viewer.pagesPanelButton("Rotate counter-clockwise").click();
    await expect
      .poll(async () => {
        const box = (await viewer.pageRegion(1).boundingBox())!;
        return box.height > box.width;
      })
      .toBe(true);
  });

  test("deletes the selected page and undoes it", async ({ viewer }) => {
    await viewer.thumbnail(2).click();
    await expect(viewer.thumbnail(2)).toHaveAttribute("aria-pressed", "true");
    await viewer.pagesPanelButton("Delete page").click();
    await expect(viewer.thumbnails).toHaveCount(2);
    await expectPageOrder(viewer, [TITLES[0], TITLES[2]]);
    await viewer.undoButton.click();
    await expectPageOrder(viewer, TITLES);
  });

  test("deletes several selected pages but never the last one", async ({ viewer }) => {
    await viewer.thumbnail(1).click();
    await viewer.thumbnail(2).click({ modifiers: ["ControlOrMeta"] });
    await viewer.pagesPanelButton("Delete 2 pages").click();
    await expectPageOrder(viewer, [TITLES[2]]);
    await viewer.pagesPanelButton("Delete page").click();
    await expect(viewer.toast("The last page can't be deleted.")).toBeVisible();
    await expect(viewer.thumbnails).toHaveCount(1);
  });

  test("moves a page up and down", async ({ viewer }) => {
    await viewer.thumbnail(2).click();
    await viewer.pagesPanelButton("Move page up").click();
    await expectPageOrder(viewer, [TITLES[1], TITLES[0], TITLES[2]]);
    await viewer.thumbnail(1).click();
    await viewer.pagesPanelButton("Move page down").click();
    await viewer.pagesPanelButton("Move page down").click();
    await expectPageOrder(viewer, [TITLES[0], TITLES[2], TITLES[1]]);
  });

  test("inserts the pages of another PDF after the current page", async ({ viewer }) => {
    await viewer.chooseFiles(
      () => viewer.pagesPanelButton("Insert pages from file").click(),
      files.attachment,
    );
    await expect(viewer.toast("3 pages inserted")).toBeVisible();
    await expect(viewer.thumbnails).toHaveCount(6);
    await expect(viewer.pageRegion(2).getByText("Chapter Alpha")).toBeVisible();
  });

  test("inserts pages by dropping a PDF on the page panel", async ({ viewer }) => {
    await viewer.dropFiles(viewer.leftPanel.getByRole("list", { name: "Pages" }), [
      {
        name: "attachment.pdf",
        mimeType: "application/pdf",
        buffer: readFileSync(files.attachment),
      },
    ]);
    await expect(viewer.toast("3 pages inserted")).toBeVisible();
    await expect(viewer.thumbnails).toHaveCount(6);
    await expect(viewer.topBar.getByText("text.pdf")).toBeVisible();
  });

  test("reorders pages by dragging a thumbnail", async ({ viewer }) => {
    // Expanded grid: all thumbnails are visible at once.
    await viewer.pagesPanelButton("Expand").click();
    const source = (await viewer.thumbnail(1).boundingBox())!;
    const target = (await viewer.thumbnail(3).boundingBox())!;
    const mouse = viewer.page.mouse;
    await mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await mouse.down();
    // Drop on the right half of the third thumbnail: the page goes after it.
    await mouse.move(target.x + target.width * 0.85, target.y + target.height / 2, { steps: 12 });
    await mouse.up();
    await expectPageOrder(viewer, [TITLES[1], TITLES[2], TITLES[0]]);
  });

  test("inserts an image as a page", async ({ viewer }) => {
    await viewer.chooseFiles(
      () => viewer.pagesPanelButton("Insert pages from file").click(),
      files.image,
    );
    await expect(viewer.toast("1 page inserted")).toBeVisible();
    await expect(viewer.thumbnails).toHaveCount(4);
  });

  test("reports an unsupported file when inserting pages", async ({ viewer }) => {
    await viewer.chooseFiles(
      () => viewer.pagesPanelButton("Insert pages from file").click(),
      files.unsupported,
    );
    await expect(viewer.toast("Unsupported file type: unsupported.xyz")).toBeVisible();
    await expect(viewer.thumbnails).toHaveCount(3);
  });

  test("inserts a blank page", async ({ viewer }) => {
    await viewer.pagesPanelButton("Insert blank page").click();
    await expect(viewer.thumbnails).toHaveCount(4);
    await expect(viewer.pageCountLabel).toHaveText("/ 4");
    await expect(viewer.pageRegion(2).getByText(TITLES[1])).toHaveCount(0);
    // Only pages near the viewport render their text.
    await viewer.goToPage(3);
    await expect(viewer.pageRegion(3).getByText(TITLES[1])).toBeVisible();
  });

  test("bookmarks a page, lists, renames and removes the bookmark", async ({ viewer }) => {
    const bookmark = viewer.leftPanel
      .getByRole("listitem")
      .nth(1)
      .getByRole("button", { name: "Bookmark page" });
    await bookmark.click();
    const remove = viewer.leftPanel
      .getByRole("listitem")
      .nth(1)
      .getByRole("button", { name: "Remove bookmark" });
    await expect(remove).toHaveAttribute("aria-pressed", "true");

    await viewer.openLeftTab("Bookmarks");
    const entry = viewer.leftPanel.getByRole("button", { name: /Page 2.*Go to page 2/ });
    await expect(entry).toBeVisible();
    await entry.click();
    await expect(viewer.pageInput).toHaveValue("2");

    await viewer.leftPanel.getByRole("button", { name: "Rename" }).click();
    const name = viewer.leftPanel.getByRole("textbox", { name: "Rename" });
    await name.fill("Important page");
    await name.press("Enter");
    await expect(viewer.leftPanel.getByRole("button", { name: /Important page/ })).toBeVisible();

    await viewer.leftPanel.getByRole("button", { name: "Remove bookmark" }).click();
    await expect(viewer.leftPanel.getByText("No bookmarks yet.", { exact: false })).toBeVisible();
  });

  test("expands the page panel into a grid and collapses it", async ({ viewer }) => {
    const narrow = (await viewer.leftSidebar.boundingBox())!.width;
    await viewer.pagesPanelButton("Expand").click();
    await expect(viewer.pagesPanelButton("Collapse")).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(async () => (await viewer.leftSidebar.boundingBox())!.width)
      .toBeGreaterThan(narrow * 1.5);
    // In the grid, thumbnails sit next to each other.
    const first = (await viewer.thumbnail(1).boundingBox())!;
    const second = (await viewer.thumbnail(2).boundingBox())!;
    expect(Math.abs(first.y - second.y)).toBeLessThan(5);
    await viewer.pagesPanelButton("Collapse").click();
    await expect
      .poll(async () => (await viewer.leftSidebar.boundingBox())!.width)
      .toBeLessThan(narrow + 2);
  });

  test("clicking a thumbnail jumps to the page", async ({ viewer }) => {
    await viewer.thumbnail(3).click();
    await expect(viewer.pageInput).toHaveValue("3");
    await expect(viewer.thumbnail(3)).toHaveAttribute("aria-current", "page");
  });

  test("hides and shows the left panel", async ({ viewer }) => {
    await viewer.topBarButton("Toggle left panel").click();
    await expect(viewer.leftPanel).toBeHidden();
    await viewer.topBarButton("Toggle left panel").click();
    await expect(viewer.leftPanel).toBeVisible();
  });
});
