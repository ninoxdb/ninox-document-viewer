import { LAYERS, LAYERS_PAGE_SIZE } from "../fixtures/e2e/generate";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { layerStates } from "./support/pdf";
import { expect, test } from "./fixtures";
import type { PagePoint, ViewerPage } from "./pages/ViewerPage";

/** Centre of a layer's square as a fraction of the page (origin top left). */
function centre(layer: { rect: readonly number[] }): PagePoint {
  const [x, y, w, h] = layer.rect;
  const [width, height] = LAYERS_PAGE_SIZE;
  return [(x + w / 2) / width, 1 - (y + h / 2) / height];
}

const WHITE = [255, 255, 255];
const RED = [255, 0, 0];
const BLUE = [0, 0, 255];

function pixel(viewer: ViewerPage, layer: { rect: readonly number[] }) {
  return expect.poll(() => viewer.pagePixel(1, centre(layer)));
}

function checkbox(viewer: ViewerPage, name: string) {
  return viewer.leftPanel.getByRole("checkbox", { name });
}

test.describe("PDF layers", () => {
  test("shows no layers tab for a PDF without layers", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.openLeftTab("Pages");
    await expect(viewer.leftTab("Contents")).toBeVisible();
    await expect(viewer.leftTab("Layers")).toHaveCount(0);
  });

  test("lists the layers with the state the file opens with", async ({ viewer, page }) => {
    await viewer.openDocument(files.layers, 1);
    await viewer.openLeftTab("Layers");
    await expect(checkbox(viewer, LAYERS.shown.name)).toBeChecked();
    await expect(checkbox(viewer, LAYERS.hidden.name)).not.toBeChecked();
    await pixel(viewer, LAYERS.shown).toEqual(RED);
    await pixel(viewer, LAYERS.hidden).toEqual(WHITE);
    await expectNoSeriousA11yViolations(page);
  });

  test("toggles layers on the page and undoes the change", async ({ viewer }) => {
    await viewer.openDocument(files.layers, 1);
    await viewer.openLeftTab("Layers");
    await checkbox(viewer, LAYERS.shown.name).uncheck();
    await checkbox(viewer, LAYERS.hidden.name).check();
    await pixel(viewer, LAYERS.shown).toEqual(WHITE);
    await pixel(viewer, LAYERS.hidden).toEqual(BLUE);

    await viewer.undoButton.click();
    await expect(checkbox(viewer, LAYERS.hidden.name)).not.toBeChecked();
    await pixel(viewer, LAYERS.hidden).toEqual(WHITE);
  });

  test("shows and hides all layers at once", async ({ viewer }) => {
    await viewer.openDocument(files.layers, 1);
    await viewer.openLeftTab("Layers");
    await viewer.leftPanel.getByRole("button", { name: "Show all" }).click();
    await expect(checkbox(viewer, LAYERS.hidden.name)).toBeChecked();
    await pixel(viewer, LAYERS.hidden).toEqual(BLUE);

    await viewer.leftPanel.getByRole("button", { name: "Hide all" }).click();
    await expect(checkbox(viewer, LAYERS.shown.name)).not.toBeChecked();
    await expect(checkbox(viewer, LAYERS.hidden.name)).not.toBeChecked();
    await pixel(viewer, LAYERS.shown).toEqual(WHITE);
  });

  test("exports the chosen layer state as the file's default", async ({ viewer }) => {
    await viewer.openDocument(files.layers, 1);
    await viewer.openLeftTab("Layers");
    await checkbox(viewer, LAYERS.shown.name).uncheck();
    await checkbox(viewer, LAYERS.hidden.name).check();

    await viewer.saveButton.click();
    const dialog = viewer.dialog("Save as / Export");
    const { bytes } = await viewer.download(() =>
      dialog.getByRole("button", { name: "Export", exact: true }).click(),
    );

    expect(await layerStates(bytes)).toEqual({
      [LAYERS.shown.name]: false,
      [LAYERS.hidden.name]: true,
    });
    expect(await layerStates(bytes, "print")).toEqual({
      [LAYERS.shown.name]: false,
      [LAYERS.hidden.name]: true,
    });
  });
});
