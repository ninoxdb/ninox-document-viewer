import { FORM_FIELDS } from "../fixtures/e2e/generate";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

const PLACE_HINT = "Click on the page to place it. Esc cancels.";

async function openSignatureDialog(viewer: ViewerPage) {
  await viewer.selectToolButton("Insert", "Signature");
  const dialog = viewer.dialog("Create signature");
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Draws a zig-zag on the signature pad. */
async function drawSignature(viewer: ViewerPage) {
  const pad = viewer.dialog("Create signature").getByLabel("Sign here", { exact: true });
  const box = (await pad.boundingBox())!;
  const mouse = viewer.page.mouse;
  await mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.6);
  await mouse.down();
  for (const [fx, fy] of [
    [0.3, 0.3],
    [0.45, 0.7],
    [0.6, 0.3],
    [0.8, 0.6],
  ]) {
    await mouse.move(box.x + box.width * fx, box.y + box.height * fy, { steps: 6 });
  }
  await mouse.up();
}

test.describe("signatures", () => {
  test("draws, saves and places a signature, and reuses it after a reload", async ({
    viewer,
    page,
  }) => {
    await viewer.openDocument(files.text, 3);
    const dialog = await openSignatureDialog(viewer);
    await expect(dialog.getByRole("radio", { name: "Draw" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expectNoSeriousA11yViolations(page, "dialog[open]");
    await dialog.getByRole("textbox", { name: "Name" }).fill("E2E Signer");
    await drawSignature(viewer);
    await expect(dialog.getByRole("checkbox", { name: "Save for later" })).toBeChecked();
    await dialog.getByRole("button", { name: "Use" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(PLACE_HINT)).toBeVisible();
    await viewer.clickOnPage(1, [0.5, 0.3]);
    await expect(page.getByText(PLACE_HINT)).toBeHidden();

    await viewer.openLeftTab("Signatures");
    await expect(
      viewer.leftPanel.getByRole("heading", { name: "Placed signatures" }),
    ).toBeVisible();
    await expect(viewer.leftPanel.getByRole("button", { name: /Go to page 1/ })).toHaveCount(1);

    await page.reload();
    await viewer.openDocument(files.text, 3);
    const again = await openSignatureDialog(viewer);
    await expect(again.getByRole("radio", { name: "Saved signatures" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await again.getByRole("button", { name: "E2E Signer" }).click();
    await expect(again).toBeHidden();
    await viewer.clickOnPage(2, [0.5, 0.3]);
    await viewer.openLeftTab("Signatures");
    await expect(viewer.leftPanel.getByRole("button", { name: /Go to page 2/ })).toHaveCount(1);
  });

  test("types a signature without saving it", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    const dialog = await openSignatureDialog(viewer);
    await dialog.getByRole("radio", { name: "Type" }).click();
    await dialog.getByRole("textbox", { name: "Type your name" }).fill("Erika Example");
    await dialog.getByRole("checkbox", { name: "Save for later" }).uncheck();
    await dialog.getByRole("button", { name: "Use" }).click();
    await viewer.clickOnPage(1, [0.5, 0.3]);
    await viewer.expectAnnotationCount(1);

    const reopened = await openSignatureDialog(viewer);
    await reopened.getByRole("radio", { name: "Saved signatures" }).click();
    await expect(reopened.getByText("No saved signatures yet.")).toBeVisible();
  });

  test("does nothing when the pad is empty", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    const dialog = await openSignatureDialog(viewer);
    await dialog.getByRole("button", { name: "Use" }).click();
    await expect(dialog).toBeVisible();
    await drawSignature(viewer);
    await dialog.getByRole("button", { name: "Clear" }).click();
    await dialog.getByRole("button", { name: "Use" }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });

  test("exports and imports saved signatures", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    let dialog = await openSignatureDialog(viewer);
    await dialog.getByRole("textbox", { name: "Name" }).fill("Exported Signer");
    await drawSignature(viewer);
    await dialog.getByRole("button", { name: "Use" }).click();
    await viewer.page.keyboard.press("Escape");

    dialog = await openSignatureDialog(viewer);
    const { download, bytes } = await viewer.download(() =>
      dialog.getByRole("button", { name: "Export", exact: true }).click(),
    );
    expect(download.suggestedFilename()).toBe("ninoxdocumentviewer-signatures.json");
    expect(new TextDecoder().decode(bytes)).toContain("Exported Signer");

    await dialog
      .getByRole("listitem")
      .filter({ has: viewer.page.getByRole("button", { name: "Exported Signer" }) })
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(dialog.getByText("No saved signatures yet.")).toBeVisible();

    await viewer.chooseFiles(
      () => dialog.getByRole("button", { name: "Import", exact: true }).click(),
      {
        name: "signatures.json",
        mimeType: "application/json",
        buffer: Buffer.from(bytes),
      },
    );
    await expect(dialog.getByRole("button", { name: "Exported Signer" })).toBeVisible();
  });

  test("signs a signature form field", async ({ viewer }) => {
    await viewer.openDocument(files.form, 1);
    await viewer.openLeftTab("Signatures");
    await expect(
      viewer.leftPanel.getByRole("button", { name: /Empty signature field/ }),
    ).toBeVisible();

    await viewer.pageRegion(1).getByRole("button", { name: FORM_FIELDS.signature }).click();
    const dialog = viewer.dialog("Create signature");
    await expect(dialog).toBeVisible();
    await drawSignature(viewer);
    await dialog.getByRole("button", { name: "Use" }).click();
    await expect(dialog).toBeHidden();
    // Placed straight into the field, no extra click needed.
    await expect(viewer.page.getByText(PLACE_HINT)).toBeHidden();
    await expect(
      viewer.leftPanel.getByRole("heading", { name: "Placed signatures" }),
    ).toBeVisible();
    await expect(viewer.leftPanel.getByRole("button", { name: /Go to page 1/ })).toHaveCount(1);
  });
});
