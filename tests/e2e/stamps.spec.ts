import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

async function openStampDialog(viewer: ViewerPage) {
  await viewer.selectToolButton("Annotate", "Stamp");
  const dialog = viewer.dialog("Stamps");
  await expect(dialog).toBeVisible();
  return dialog;
}

async function createCustomStamp(viewer: ViewerPage, text: string) {
  const dialog = await openStampDialog(viewer);
  await dialog.getByRole("textbox", { name: "Text" }).fill(text);
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(dialog.getByRole("button", { name: text.toUpperCase() })).toBeVisible();
  return dialog;
}

test.describe("stamps", () => {
  test.beforeEach(async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
  });

  test("places a standard stamp with a click", async ({ viewer, page }) => {
    const dialog = await openStampDialog(viewer);
    await expectNoSeriousA11yViolations(page, "dialog[open]");
    await dialog.getByRole("button", { name: "APPROVED" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Click on the page to place it. Esc cancels.")).toBeVisible();
    await viewer.clickOnPage(1, [0.5, 0.3]);
    await expect(page.getByText("Click on the page to place it. Esc cancels.")).toBeHidden();
    await viewer.openRightTab("Properties");
    await expect(viewer.rightSidebar.getByText("APPROVED", { exact: true })).toBeVisible();
    await viewer.expectAnnotationCount(1);
  });

  test("Escape cancels placing a stamp", async ({ viewer, page }) => {
    const dialog = await openStampDialog(viewer);
    await dialog.getByRole("button", { name: "DRAFT" }).click();
    await expect(page.getByText("Click on the page to place it. Esc cancels.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText("Click on the page to place it. Esc cancels.")).toBeHidden();
    await viewer.clickOnPage(1, [0.5, 0.3]);
    await viewer.expectAnnotationCount(0);
  });

  test("the add button needs stamp text", async ({ viewer }) => {
    const dialog = await openStampDialog(viewer);
    await expect(dialog.getByRole("button", { name: "Add" })).toBeDisabled();
    await dialog.getByRole("textbox", { name: "Text" }).fill("   ");
    await expect(dialog.getByRole("button", { name: "Add" })).toBeDisabled();
  });

  test("creates a custom stamp that is kept after a reload", async ({ viewer, page }) => {
    const dialog = await createCustomStamp(viewer, "e2e checked");
    await dialog.getByRole("button", { name: "E2E CHECKED" }).click();
    await viewer.clickOnPage(1, [0.5, 0.3]);
    await viewer.expectAnnotationCount(1);

    await page.reload();
    await expect(viewer.emptyStateHeading).toBeVisible();
    await viewer.openDocument(files.text, 3);
    const reopened = await openStampDialog(viewer);
    await expect(reopened.getByRole("button", { name: "E2E CHECKED" })).toBeVisible();
  });

  test("deletes a custom stamp", async ({ viewer }) => {
    const dialog = await createCustomStamp(viewer, "to be removed");
    await dialog
      .getByRole("listitem")
      .filter({ has: viewer.page.getByRole("button", { name: "TO BE REMOVED" }) })
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(dialog.getByRole("button", { name: "TO BE REMOVED" })).toHaveCount(0);
  });

  test("exports the stamp library and imports it again", async ({ viewer }) => {
    const dialog = await createCustomStamp(viewer, "exported stamp");
    const { download, bytes } = await viewer.download(() =>
      dialog.getByRole("button", { name: "Export", exact: true }).click(),
    );
    expect(download.suggestedFilename()).toBe("ninoxdocumentviewer-stamps.json");
    const json = new TextDecoder().decode(bytes);
    expect(json).toContain("EXPORTED STAMP");

    await dialog
      .getByRole("listitem")
      .filter({ has: viewer.page.getByRole("button", { name: "EXPORTED STAMP" }) })
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(dialog.getByRole("button", { name: "EXPORTED STAMP" })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Export", exact: true })).toBeDisabled();

    await viewer.chooseFiles(
      () => dialog.getByRole("button", { name: "Import", exact: true }).click(),
      {
        name: "stamps.json",
        mimeType: "application/json",
        buffer: Buffer.from(bytes),
      },
    );
    await expect(dialog.getByRole("button", { name: "EXPORTED STAMP" })).toBeVisible();
    await expect(viewer.toast("1 item imported")).toBeVisible();
  });

  test("rejects an invalid stamp library file", async ({ viewer }) => {
    const dialog = await openStampDialog(viewer);
    await viewer.chooseFiles(
      () => dialog.getByRole("button", { name: "Import", exact: true }).click(),
      {
        name: "broken.json",
        mimeType: "application/json",
        buffer: Buffer.from("{ not json"),
      },
    );
    await expect(viewer.page.getByRole("alert")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Export", exact: true })).toBeDisabled();
  });
});
