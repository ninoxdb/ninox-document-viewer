import { PNG_SIZE } from "../fixtures/e2e/generate";
import { files } from "./support/files";
import { isJpeg, isPng, pngSize } from "./support/pdf";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

async function exportImage(
  viewer: ViewerPage,
  options: { format: "PNG" | "JPEG"; annotations: "Flatten into page" | "Exclude" },
) {
  await viewer.saveButton.click();
  const dialog = viewer.dialog("Save as / Export");
  await dialog.getByRole("radio", { name: options.format }).click();
  await dialog
    .getByRole("combobox", { name: "Resolution" })
    .selectOption({ label: "100 % (original)" });
  await dialog.getByRole("radio", { name: options.annotations }).click();
  const result = await viewer.download(() =>
    dialog.getByRole("button", { name: "Export", exact: true }).click(),
  );
  await expect(dialog).toBeHidden();
  return result;
}

test.describe("images", () => {
  test.beforeEach(async ({ viewer }) => {
    await viewer.openDocument(files.image, 1);
  });

  test("draws on an image and exports it as PNG with the drawing flattened", async ({ viewer }) => {
    await viewer.selectTool("Draw", "Pen");
    await viewer.dragOnPage(1, [
      [0.1, 0.2],
      [0.5, 0.8],
      [0.9, 0.2],
    ]);
    await viewer.selectTool("Draw", "Rectangle");
    await viewer.dragOnPage(1, [
      [0.6, 0.6],
      [0.8, 0.9],
    ]);
    await viewer.expectAnnotationCount(2);

    const drawn = await exportImage(viewer, { format: "PNG", annotations: "Flatten into page" });
    expect(drawn.download.suggestedFilename()).toBe("image.png");
    expect(isPng(drawn.bytes)).toBe(true);
    expect(pngSize(drawn.bytes)).toEqual(PNG_SIZE);

    const plain = await exportImage(viewer, { format: "PNG", annotations: "Exclude" });
    expect(pngSize(plain.bytes)).toEqual(PNG_SIZE);
    expect(Buffer.from(drawn.bytes).equals(Buffer.from(plain.bytes))).toBe(false);
  });

  test("exports an image as JPEG", async ({ viewer }) => {
    const { download, bytes } = await exportImage(viewer, {
      format: "JPEG",
      annotations: "Flatten into page",
    });
    expect(download.suggestedFilename()).toBe("image.jpg");
    expect(isJpeg(bytes)).toBe(true);
  });

  test("offers editable annotations only for PDF output", async ({ viewer }) => {
    await viewer.saveButton.click();
    const dialog = viewer.dialog("Save as / Export");
    await dialog.getByRole("radio", { name: "PNG" }).click();
    await expect(dialog.getByRole("radio", { name: "Include (editable)" })).toHaveCount(0);
    await dialog.getByRole("radio", { name: "PDF" }).click();
    await expect(dialog.getByRole("radio", { name: "Include (editable)" })).toBeVisible();
  });
});
