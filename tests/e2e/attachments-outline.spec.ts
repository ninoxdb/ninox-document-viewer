import { ATTACHMENT_CONTENT, ATTACHMENT_NAME, OUTLINE_TITLES } from "../fixtures/e2e/generate";
import { files } from "./support/files";
import { inspectPdf } from "./support/pdf";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

const ADDED = {
  name: "e2e-added.txt",
  mimeType: "text/plain",
  buffer: Buffer.from("Added by the e2e suite\n"),
};

async function exportPdf(viewer: ViewerPage, version: string): Promise<Uint8Array> {
  await viewer.saveButton.click();
  const dialog = viewer.dialog("Save as / Export");
  // Images default to image export.
  await dialog.getByRole("radio", { name: "PDF" }).click();
  await dialog.getByRole("combobox", { name: "PDF version" }).selectOption(version);
  const { bytes } = await viewer.download(() =>
    dialog.getByRole("button", { name: "Export", exact: true }).click(),
  );
  await expect(dialog).toBeHidden();
  return bytes;
}

test.describe("attachments", () => {
  test("lists and downloads a file embedded in the PDF", async ({ viewer }) => {
    await viewer.openDocument(files.attachment, 3);
    await viewer.openLeftTab("Attachments");
    await expect(viewer.leftPanel.getByText(ATTACHMENT_NAME)).toBeVisible();
    await expect(viewer.leftPanel.getByText(/In document · Synthetic notes/)).toBeVisible();
    const { download, bytes } = await viewer.download(() =>
      viewer.leftPanel.getByRole("button", { name: `Download ${ATTACHMENT_NAME}` }).click(),
    );
    expect(download.suggestedFilename()).toBe(ATTACHMENT_NAME);
    expect(new TextDecoder().decode(bytes)).toBe(ATTACHMENT_CONTENT);
  });

  test("adds, downloads and removes an attachment", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.openLeftTab("Attachments");
    await expect(viewer.leftPanel.getByText("No attachments.")).toBeVisible();
    await viewer.chooseFiles(
      () => viewer.leftPanel.getByRole("button", { name: "Attach file" }).click(),
      ADDED,
    );
    await expect(viewer.toast("Attachment added")).toBeVisible();
    await expect(viewer.leftPanel.getByText(/Added by you/)).toBeVisible();
    const { bytes } = await viewer.download(() =>
      viewer.leftPanel.getByRole("button", { name: `Download ${ADDED.name}` }).click(),
    );
    expect(Buffer.from(bytes).equals(ADDED.buffer)).toBe(true);
    await viewer.leftPanel.getByRole("button", { name: "Delete" }).click();
    await expect(viewer.leftPanel.getByText("No attachments.")).toBeVisible();
  });

  test("keeps embedded and added attachments in an exported PDF", async ({ viewer }) => {
    await viewer.openDocument(files.attachment, 3);
    await viewer.ribbonTab("Insert").click();
    await viewer.chooseFiles(() => viewer.tool("Attach file").click(), ADDED);
    await expect(viewer.toast("Attachment added")).toBeVisible();
    const summary = await inspectPdf(await exportPdf(viewer, "1.7"));
    expect(Object.keys(summary.attachments).sort()).toEqual([ADDED.name, ATTACHMENT_NAME]);
  });

  test("exports PDF/A-3b with an attachment without warnings", async ({ viewer }) => {
    // An image has no fonts, so the PDF/A export needs no font substitutions.
    await viewer.openDocument(files.image, 1);
    await viewer.ribbonTab("Insert").click();
    await viewer.chooseFiles(() => viewer.tool("Attach file").click(), ADDED);
    const summary = await inspectPdf(await exportPdf(viewer, "PDF/A-3b"));
    expect(summary.pdfa).toEqual({ part: "3", conformance: "B" });
    expect(new TextDecoder().decode(summary.attachments[ADDED.name])).toBe(ADDED.buffer.toString());
  });
});

test.describe("contents (outline)", () => {
  test("shows the outline and jumps to its entries", async ({ viewer }) => {
    await viewer.openDocument(files.attachment, 3);
    await viewer.openLeftTab("Contents");
    const tree = viewer.leftPanel.getByRole("tree");
    for (const title of OUTLINE_TITLES)
      await expect(tree.getByRole("button", { name: title })).toBeVisible();
    await tree.getByRole("button", { name: OUTLINE_TITLES[2] }).click();
    await expect(viewer.pageInput).toHaveValue("3");
    await tree.getByRole("button", { name: OUTLINE_TITLES[1] }).click();
    await expect(viewer.pageInput).toHaveValue("2");
  });

  test("tells when a document has no outline", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.openLeftTab("Contents");
    await expect(
      viewer.leftPanel.getByText("This document has no table of contents."),
    ).toBeVisible();
  });
});
