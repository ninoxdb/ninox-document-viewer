import { XFDF_TEXTS } from "../fixtures/e2e/generate";
import { files } from "./support/files";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

async function importXfdf(viewer: ViewerPage, file: Parameters<ViewerPage["chooseFiles"]>[1]) {
  await viewer.ribbonTab("Annotate").click();
  await viewer.chooseFiles(() => viewer.tool("Import annotations (XFDF)").click(), file);
}

test.describe("XFDF", () => {
  test.beforeEach(async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
  });

  test("imports annotations, replies and comments from an XFDF file", async ({ viewer }) => {
    await importXfdf(viewer, files.xfdf);
    await expect(viewer.toast("3 annotations imported")).toBeVisible();
    await viewer.expectAnnotationCount(3);
    const note = viewer.commentCard(XFDF_TEXTS.reply);
    await expect(note.getByRole("textbox", { name: "Add a comment…" })).toHaveValue(
      XFDF_TEXTS.note,
    );
    await expect(viewer.commentCards.filter({ hasText: "Page 2" })).toHaveCount(1);
    await viewer.goToPage(2);
    await expect(viewer.pageRegion(2).getByText(XFDF_TEXTS.freetext)).toBeVisible();
  });

  test("opening an XFDF file imports it into the open document", async ({ viewer }) => {
    await viewer.open(files.xfdf);
    await expect(viewer.toast("3 annotations imported")).toBeVisible();
    await expect(viewer.pageCountLabel).toHaveText("/ 3");
    await viewer.expectAnnotationCount(3);
  });

  test("importing the same XFDF twice replaces instead of duplicating", async ({ viewer }) => {
    await importXfdf(viewer, files.xfdf);
    await expect(viewer.toast("3 annotations imported")).toBeVisible();
    await importXfdf(viewer, files.xfdf);
    await viewer.expectAnnotationCount(3);
  });

  test("exports annotations as XFDF and imports them again", async ({ viewer }) => {
    await importXfdf(viewer, files.xfdf);
    await viewer.selectTool("Draw", "Rectangle");
    await viewer.dragOnPage(1, [
      [0.2, 0.2],
      [0.4, 0.3],
    ]);
    await viewer.expectAnnotationCount(4);

    await viewer.ribbonTab("Annotate").click();
    const { download, bytes } = await viewer.download(() =>
      viewer.tool("Export annotations (XFDF)").click(),
    );
    expect(download.suggestedFilename()).toBe("text.xfdf");
    const xml = new TextDecoder().decode(bytes);
    expect(xml).toContain("<square");
    expect(xml).toContain(XFDF_TEXTS.reply);

    // Start over with the plain PDF (discarding the unsaved edits) and bring the annotations back.
    await viewer.open(files.text);
    await viewer
      .dialog(/^Save changes to /)
      .getByRole("button", { name: "Don't save" })
      .click();
    await expect(viewer.pageCountLabel).toHaveText("/ 3");
    await viewer.expectAnnotationCount(0);
    await importXfdf(viewer, {
      name: "roundtrip.xfdf",
      mimeType: "application/vnd.adobe.xfdf",
      buffer: Buffer.from(bytes),
    });
    await expect(viewer.toast("4 annotations imported")).toBeVisible();
    await viewer.expectAnnotationCount(4);
    await expect(viewer.commentCard(XFDF_TEXTS.reply)).toHaveCount(1);
  });

  test("reports a malformed XFDF file and keeps the annotations", async ({ viewer }) => {
    await importXfdf(viewer, {
      name: "broken.xfdf",
      mimeType: "application/xml",
      buffer: Buffer.from("<xfdf><annots>"),
    });
    await expect(viewer.toast(/not well-formed/)).toBeVisible();
    await viewer.expectAnnotationCount(0);
  });
});
