import { unzipSync } from "fflate";
import { ATTACHMENT_CONTENT, ATTACHMENT_NAME, FORM_FIELDS } from "../fixtures/e2e/generate";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import {
  PasswordRequiredError,
  inspectPdf,
  isJpeg,
  isPng,
  markupSubtypes,
  openPdf,
  pngSize,
} from "./support/pdf";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

/** pdf.js permission flag for printing. */
const PERMISSION_PRINT = 4;

async function openExportDialog(viewer: ViewerPage) {
  await viewer.saveButton.click();
  const dialog = viewer.dialog("Save as / Export");
  await expect(dialog).toBeVisible();
  return dialog;
}

async function runExport(viewer: ViewerPage, dialog: ReturnType<ViewerPage["dialog"]>) {
  const result = await viewer.download(() =>
    dialog.getByRole("button", { name: "Export", exact: true }).click(),
  );
  await expect(dialog).toBeHidden();
  return result;
}

test.describe("export", () => {
  test("export dialog has no serious a11y violations", async ({ viewer, page }) => {
    await viewer.openDocument(files.form, 1);
    const dialog = await openExportDialog(viewer);
    await dialog.getByRole("checkbox", { name: "Protect with password" }).check();
    await expectNoSeriousA11yViolations(page, "dialog[open]");
  });

  test("offers no password protection for PDF 1.4", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    const dialog = await openExportDialog(viewer);
    await dialog.getByRole("combobox", { name: "PDF version" }).selectOption("1.4");
    await expect(
      dialog.getByText("PDF 1.4 cannot be encrypted safely. Choose PDF 1.5 or later."),
    ).toBeVisible();
    await expect(dialog.getByRole("checkbox", { name: "Protect with password" })).toBeDisabled();
    await expect(dialog.getByLabel("Password to open")).toHaveCount(0);
  });

  for (const version of ["1.4", "2.0"]) {
    test(`exports PDF ${version}`, async ({ viewer }) => {
      await viewer.openDocument(files.text, 3);
      const dialog = await openExportDialog(viewer);
      await dialog.getByRole("combobox", { name: "PDF version" }).selectOption(version);
      const { download, bytes } = await runExport(viewer, dialog);
      expect(download.suggestedFilename()).toBe("text.pdf");
      const summary = await inspectPdf(bytes);
      expect(summary.headerVersion).toBe(version);
      expect(summary.pageCount).toBe(3);
      expect(summary.text[1]).toContain("quokka");
      await expect(viewer.toast("Saved text.pdf")).toBeVisible();
    });
  }

  test("exports PDF/A-3b with the embedded file", async ({ viewer }) => {
    await viewer.openDocument(files.attachment, 3);
    const dialog = await openExportDialog(viewer);
    await dialog.getByRole("combobox", { name: "PDF version" }).selectOption("PDF/A-3b");
    await expect(dialog.getByText(/PDF\/A is for long-term archiving/)).toBeVisible();
    await expect(dialog.getByText("PDF/A does not allow encryption.")).toBeVisible();
    await expect(dialog.getByLabel("Password to open")).toHaveCount(0);
    const { bytes } = await viewer.download(() =>
      dialog.getByRole("button", { name: "Export", exact: true }).click(),
    );
    // The source uses the non-embedded standard font Helvetica, which the exporter reports.
    await expect(dialog.getByRole("status")).toContainText(
      "Fonts used by the source page are not embedded: Helvetica",
    );
    const summary = await inspectPdf(bytes);
    expect(summary.pdfa).toEqual({ part: "3", conformance: "B" });
    expect(Object.keys(summary.attachments)).toContain(ATTACHMENT_NAME);
    expect(new TextDecoder().decode(summary.attachments[ATTACHMENT_NAME])).toBe(ATTACHMENT_CONTENT);
  });

  test("includes annotations as editable annotations by default", async ({ viewer }) => {
    await viewer.openDocument(files.annotated, 1);
    const dialog = await openExportDialog(viewer);
    await expect(dialog.getByRole("radio", { name: "Include (editable)" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    const summary = await inspectPdf((await runExport(viewer, dialog)).bytes);
    expect(markupSubtypes(summary)).toEqual([
      "FreeText",
      "Highlight",
      "Ink",
      "Square",
      "Text",
      "Text",
    ]);
    expect(summary.annotations[0].find((a) => a.subtype === "Text" && !a.inReplyTo)?.contents).toBe(
      "Synthetic sticky note",
    );
  });

  test("free text keeps its text in /Contents", async ({ viewer }) => {
    await viewer.openDocument(files.annotated, 1);
    const dialog = await openExportDialog(viewer);
    const summary = await inspectPdf((await runExport(viewer, dialog)).bytes);
    expect(summary.annotations[0].find((a) => a.subtype === "FreeText")?.contents).toBe(
      "Synthetic free text",
    );
  });

  test("flattens annotations into the page", async ({ viewer }) => {
    await viewer.openDocument(files.annotated, 1);
    const dialog = await openExportDialog(viewer);
    await dialog.getByRole("radio", { name: "Flatten into page" }).click();
    const summary = await inspectPdf((await runExport(viewer, dialog)).bytes);
    expect(markupSubtypes(summary)).toEqual([]);
    expect(summary.text[0]).toContain("Synthetic free text");
  });

  test("excludes annotations", async ({ viewer }) => {
    await viewer.openDocument(files.annotated, 1);
    const dialog = await openExportDialog(viewer);
    await dialog.getByRole("radio", { name: "Exclude" }).click();
    const summary = await inspectPdf((await runExport(viewer, dialog)).bytes);
    expect(markupSubtypes(summary)).toEqual([]);
    expect(summary.text[0]).not.toContain("Synthetic free text");
  });

  test("flattens form fields", async ({ viewer }) => {
    await viewer.openDocument(files.form, 1);
    await viewer
      .pageRegion(1)
      .getByRole("textbox", { name: FORM_FIELDS.text })
      .fill("Flattened Name");
    const dialog = await openExportDialog(viewer);
    await dialog.getByRole("checkbox", { name: "Flatten form fields" }).check();
    const { bytes } = await viewer.download(() =>
      dialog.getByRole("button", { name: "Export", exact: true }).click(),
    );
    // The fixture's signature field has no appearance, so the dialog stays open with a note.
    await expect(dialog.getByRole("status")).toContainText("Saved with notes:");
    await expect(dialog.getByRole("status")).toContainText("without appearance stream");
    await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
    await expect(dialog).toBeHidden();
    const summary = await inspectPdf(bytes);
    expect(summary.annotations[0].filter((a) => a.subtype === "Widget")).toEqual([]);
    expect(summary.text[0]).toContain("Flattened Name");
  });

  test("exports a page range", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    const dialog = await openExportDialog(viewer);
    await dialog.getByRole("radio", { name: "Range" }).click();
    await dialog.getByRole("textbox", { name: "Range" }).fill("2-3");
    const summary = await inspectPdf((await runExport(viewer, dialog)).bytes);
    expect(summary.pageCount).toBe(2);
    expect(summary.text[0]).toContain("Page Two");
    expect(summary.text[1]).toContain("Page Three");
  });

  test("exports only the current page", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.goToPage(3);
    const dialog = await openExportDialog(viewer);
    await dialog.getByRole("radio", { name: "Current page" }).click();
    const summary = await inspectPdf((await runExport(viewer, dialog)).bytes);
    expect(summary.pageCount).toBe(1);
    expect(summary.text[0]).toContain("Page Three");
  });

  for (const range of ["5-9", "abc", ""]) {
    test(`rejects the invalid page range "${range}"`, async ({ viewer, page }) => {
      await viewer.openDocument(files.text, 3);
      const dialog = await openExportDialog(viewer);
      await dialog.getByRole("radio", { name: "Range" }).click();
      await dialog.getByRole("textbox", { name: "Range" }).fill(range);
      let downloaded = false;
      page.on("download", () => (downloaded = true));
      await dialog.getByRole("button", { name: "Export", exact: true }).click();
      await expect(dialog.getByRole("alert")).toBeVisible();
      await expect(dialog).toBeVisible();
      expect(downloaded).toBe(false);
    });
  }

  test("protects the PDF with a password and permissions", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    const dialog = await openExportDialog(viewer);
    await dialog.getByRole("checkbox", { name: "Protect with password" }).check();
    await dialog.getByLabel("Password to open").fill("e2e-open");
    await dialog.getByLabel("Permissions password").fill("e2e-owner");
    await dialog.getByRole("checkbox", { name: "Allow printing" }).uncheck();
    const { bytes } = await runExport(viewer, dialog);

    await expect(openPdf(bytes)).rejects.toBeInstanceOf(PasswordRequiredError);
    await expect(openPdf(bytes, "wrong")).rejects.toBeInstanceOf(PasswordRequiredError);
    const summary = await inspectPdf(bytes, "e2e-open");
    expect(summary.pageCount).toBe(3);
    expect(summary.permissions).not.toBeNull();
    expect(summary.permissions).not.toContain(PERMISSION_PRINT);
  });

  test("the exported protected PDF opens in the viewer with its password", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    const dialog = await openExportDialog(viewer);
    await dialog.getByRole("checkbox", { name: "Protect with password" }).check();
    await dialog.getByLabel("Password to open").fill("e2e-open");
    const { bytes } = await runExport(viewer, dialog);
    await viewer.open({
      name: "protected.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(bytes),
    });
    const prompt = viewer.dialog("Password protected document");
    await prompt.getByLabel("Password").fill("e2e-open");
    await prompt.getByRole("button", { name: "Unlock" }).click();
    await expect(viewer.topBar.getByText("protected.pdf")).toBeVisible();
    await expect(viewer.pageCountLabel).toHaveText("/ 3");
  });

  test("keeps page rotation and deletions in the exported PDF", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.openLeftTab("Pages");
    await viewer.thumbnail(1).click();
    await viewer.pagesPanelButton("Rotate clockwise").click();
    await viewer.thumbnail(3).click();
    await viewer.pagesPanelButton("Delete page").click();
    const dialog = await openExportDialog(viewer);
    const summary = await inspectPdf((await runExport(viewer, dialog)).bytes);
    expect(summary.pageCount).toBe(2);
    expect(summary.rotations).toEqual([90, 0]);
  });

  test("marks unsaved changes and clears the mark after saving", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    const unsaved = viewer.topBar.getByRole("img", { name: "Unsaved changes" });
    await expect(unsaved).toHaveCount(0);
    await viewer.selectTool("Draw", "Rectangle");
    await viewer.dragOnPage(1, [
      [0.2, 0.2],
      [0.4, 0.3],
    ]);
    await expect(unsaved).toBeVisible();
    await runExport(viewer, await openExportDialog(viewer));
    await expect(unsaved).toHaveCount(0);
  });

  test("uses the file name typed in the dialog", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    const dialog = await openExportDialog(viewer);
    await dialog.getByRole("textbox", { name: "File name" }).fill("renamed-copy.pdf");
    const { download } = await runExport(viewer, dialog);
    expect(download.suggestedFilename()).toBe("renamed-copy.pdf");
  });

  test("exports the current page as PNG", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    const dialog = await openExportDialog(viewer);
    await dialog.getByRole("radio", { name: "PNG" }).click();
    await expect(dialog.getByRole("combobox", { name: "PDF version" })).toHaveCount(0);
    await dialog.getByRole("combobox", { name: "Resolution" }).selectOption("96");
    await dialog.getByRole("radio", { name: "Current page" }).click();
    const { download, bytes } = await runExport(viewer, dialog);
    expect(download.suggestedFilename()).toBe("text.png");
    expect(isPng(bytes)).toBe(true);
    // A4 at 96 dpi.
    expect(pngSize(bytes)).toEqual({ width: 794, height: 1123 });
  });

  test("exports several pages as JPEG files in a zip", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    const dialog = await openExportDialog(viewer);
    await dialog.getByRole("radio", { name: "JPEG" }).click();
    await dialog.getByRole("combobox", { name: "Resolution" }).selectOption("96");
    const { download, bytes } = await runExport(viewer, dialog);
    expect(download.suggestedFilename()).toBe("text.zip");
    const entries = unzipSync(bytes);
    expect(Object.keys(entries).sort()).toEqual(["text-1.jpg", "text-2.jpg", "text-3.jpg"]);
    for (const content of Object.values(entries)) expect(isJpeg(content)).toBe(true);
  });

  test("cancel closes the dialog without downloading", async ({ viewer, page }) => {
    await viewer.openDocument(files.text, 3);
    const dialog = await openExportDialog(viewer);
    let downloaded = false;
    page.on("download", () => (downloaded = true));
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    expect(downloaded).toBe(false);
  });
});
