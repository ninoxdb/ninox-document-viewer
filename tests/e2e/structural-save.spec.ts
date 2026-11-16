/**
 * spec-hardening D-6 c/e in a real browser: with the `structuralSave` prop, deleting a page that
 * has annotations asks with the counts, and the first structural change of a signed PDF asks
 * whether the signatures may become invalid. Cancel keeps the page; confirming deletes it.
 */
import { buildSignedWidgetPdf, buildTwoSquaresPdf } from "../fixtures/dataSafetyPdfs";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";
import { viewerUrl } from "./support/host";

const SIGNED_TEXT = "The digital signatures in this PDF will become invalid when it is saved.";
const DELETE_TEXT = "Page 1 has 2 annotations (2 by other users). Delete the page with them?";

async function openWithStructuralSave(viewer: ViewerPage, bytes: Uint8Array, name: string) {
  await viewer.goto(viewerUrl({ author: "Me", structuralSave: true }));
  await viewer.openDocument({ name, mimeType: "application/pdf", buffer: Buffer.from(bytes) }, 2);
  await viewer.openLeftTab("Pages");
  await expect(viewer.thumbnails).toHaveCount(2);
}

async function deletePage(viewer: ViewerPage, pageNumber: number) {
  await viewer.thumbnail(pageNumber).click();
  await expect(viewer.pagesPanelButton("Delete page")).toBeEnabled();
  await viewer.pagesPanelButton("Delete page").click();
}

test.describe("structural save confirms", () => {
  test("deleting a page with annotations asks with the counts", async ({ viewer, page }) => {
    await openWithStructuralSave(viewer, await buildTwoSquaresPdf(), "squares.pdf");

    await deletePage(viewer, 1);
    const dialog = page.getByRole("dialog").filter({ hasText: DELETE_TEXT });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(viewer.thumbnails).toHaveCount(2);

    await deletePage(viewer, 1);
    await page
      .getByRole("dialog")
      .filter({ hasText: DELETE_TEXT })
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(viewer.thumbnails).toHaveCount(1);
  });

  test("the first structural change of a signed PDF asks first", async ({ viewer, page }) => {
    await openWithStructuralSave(viewer, await buildSignedWidgetPdf(2), "signed.pdf");

    await deletePage(viewer, 2);
    const dialog = page.getByRole("dialog").filter({ hasText: SIGNED_TEXT });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(viewer.thumbnails).toHaveCount(2);

    await deletePage(viewer, 2);
    await page
      .getByRole("dialog")
      .filter({ hasText: SIGNED_TEXT })
      .getByRole("button", { name: "Continue" })
      .click();
    await expect(viewer.thumbnails).toHaveCount(1);
  });
});
