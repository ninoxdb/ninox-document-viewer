/**
 * spec-live-check-2 in a real browser (layout cannot be checked in jsdom):
 * - L2-6: the option list of an editable combo box near the bottom of a page opens upwards and
 *   every option lies inside the page box (`.nxdv-page` clips with overflow: hidden).
 * - L2-7: the quick action bar of an annotation at the left page edge lies inside the page box
 *   with at least 4 px margin; at the top edge it sits below the selection, inside the page box.
 * - L2-16: a disabled burger-menu item is dimmed and gets no hover highlight. The dev app passes
 *   no host props that make a real item disabled (Flatten, Close without saving), so the test adds
 *   a disabled copy of a real item to the open menu.
 */
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import type { Locator } from "@playwright/test";
import { files } from "./support/files";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

const MARGIN = 4;
const TOLERANCE = 0.5;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function box(locator: Locator): Promise<Box> {
  const b = await locator.boundingBox();
  if (!b) throw new Error("Element has no box");
  return b;
}

const inside = (inner: Box, outer: Box, margin = 0) =>
  inner.x >= outer.x + margin - TOLERANCE &&
  inner.y >= outer.y + margin - TOLERANCE &&
  inner.x + inner.width <= outer.x + outer.width - margin + TOLERANCE &&
  inner.y + inner.height <= outer.y + outer.height - margin + TOLERANCE;

/** One page with an editable combo box 30 pt above the bottom edge and `count` options. */
async function comboNearBottom(count: number) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  const combo = doc.getForm().createDropdown("bottom_combo");
  combo.setOptions(Array.from({ length: count }, (_, i) => `Choice ${i + 1}`));
  combo.enableEditing();
  combo.addToPage(page, { x: 200, y: 30, width: 180, height: 22 });
  doc.getForm().updateFieldAppearances(font);
  return {
    name: "combo-bottom.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await doc.save({ useObjectStreams: false })),
  };
}

const pageBox = (viewer: ViewerPage) => viewer.page.locator(".nxdv-page").first();

async function atFullSize(viewer: ViewerPage) {
  await viewer.zoomSelect.selectOption("1");
  await expect.poll(() => viewer.zoomPercent()).toBe(100);
}

test.describe("editable combo box list (L2-6)", () => {
  test("opens upwards near the page bottom and keeps every option inside the page", async ({
    viewer,
  }) => {
    await viewer.openDocument(await comboNearBottom(8), 1);
    await atFullSize(viewer);
    const field = viewer.pageRegion(1).getByRole("combobox", { name: "bottom_combo" });
    // Guard: the fixture's dropdown imports as an editable combo box (a text input, not a select).
    await expect(field).toHaveJSProperty("tagName", "INPUT");
    await field.scrollIntoViewIfNeeded();

    await viewer.pageRegion(1).getByRole("button", { name: "Show options" }).click();

    const list = viewer.page.getByRole("listbox");
    await expect(list.getByRole("option")).toHaveCount(8);
    const page = await box(pageBox(viewer));
    const input = await box(field);
    const listBox = await box(list);
    expect(listBox.y + listBox.height).toBeLessThanOrEqual(input.y + TOLERANCE);
    for (const option of await list.getByRole("option").all())
      expect(inside(await box(option), page), await option.innerText()).toBe(true);
  });
});

test.describe("quick action bar inside the page (L2-7)", () => {
  async function drawRectangle(viewer: ViewerPage, from: [number, number], to: [number, number]) {
    await viewer.selectTool("Draw", "Rectangle");
    await viewer.dragOnPage(1, [from, to]);
    await expect(viewer.quickBar).toBeVisible();
  }

  test("at the left page edge it shifts instead of being cut off", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await atFullSize(viewer);

    await drawRectangle(viewer, [0.01, 0.4], [0.04, 0.45]);

    const page = await box(pageBox(viewer));
    const bar = await box(viewer.quickBar);
    expect(bar.x).toBeGreaterThanOrEqual(page.x + MARGIN - TOLERANCE);
    expect(inside(bar, page, MARGIN)).toBe(true);
  });

  test("at the top page edge it sits below the selection, inside the page", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await atFullSize(viewer);

    await drawRectangle(viewer, [0.45, 0.004], [0.55, 0.03]);

    const page = await box(pageBox(viewer));
    const bar = await box(viewer.quickBar);
    const selection = await box(viewer.page.locator(".nxdv-selection").first());
    expect(bar.y).toBeGreaterThanOrEqual(selection.y + selection.height - TOLERANCE);
    expect(inside(bar, page, MARGIN)).toBe(true);
  });
});

test.describe("placement on a rotated page (L2-6, L2-7)", () => {
  async function rotateFirstPage(viewer: ViewerPage) {
    await viewer.openLeftTab("Pages");
    await viewer.pagesPanelButton("Rotate clockwise").click();
    await expect
      .poll(async () => {
        const b = await box(pageBox(viewer));
        return b.width > b.height;
      })
      .toBe(true);
  }

  test("the quick action bar of a selection in the top right corner stays inside the page", async ({
    viewer,
  }) => {
    await viewer.openDocument(files.text, 3);
    await rotateFirstPage(viewer);

    await viewer.selectTool("Draw", "Rectangle");
    await viewer.dragOnPage(1, [
      [0.9, 0.01],
      [0.97, 0.05],
    ]);
    await expect(viewer.quickBar).toBeVisible();

    expect(inside(await box(viewer.quickBar), await box(pageBox(viewer)))).toBe(true);
  });

  test("the combo box list near the (rotated) bottom edge keeps every option inside the page", async ({
    viewer,
  }) => {
    await viewer.openDocument(await comboNearBottom(8), 1);
    await rotateFirstPage(viewer);
    const field = viewer.pageRegion(1).getByRole("combobox", { name: "bottom_combo" });
    await field.scrollIntoViewIfNeeded();

    await viewer.pageRegion(1).getByRole("button", { name: "Show options" }).click();

    const list = viewer.page.getByRole("listbox");
    await expect(list.getByRole("option")).toHaveCount(8);
    const page = await box(pageBox(viewer));
    for (const option of await list.getByRole("option").all())
      expect(inside(await box(option), page), await option.innerText()).toBe(true);
  });
});

test.describe("disabled burger menu item (L2-16)", () => {
  test("is dimmed and has no hover background", async ({ viewer }) => {
    await viewer.goto("/?titlebar=0");
    await viewer.chooseFiles(() => viewer.chooseFromMainMenu("Open file"), files.text);
    await expect(viewer.pageRegion(1)).toBeVisible();
    await viewer.mainMenuButton.click();
    await expect(viewer.mainMenu).toBeVisible();
    await viewer.mainMenu
      .getByRole("menuitem")
      .first()
      .evaluate((item) => {
        const probe = item.cloneNode(true) as HTMLButtonElement;
        probe.disabled = true;
        probe.id = "disabled-probe";
        item.parentElement!.appendChild(probe);
      });
    const disabled = viewer.mainMenu.locator("#disabled-probe");
    const style = (el: Locator) =>
      el.evaluate((n) => {
        const s = getComputedStyle(n);
        return { opacity: Number(s.opacity), background: s.backgroundColor };
      });
    const enabled = viewer.mainMenuItem("Settings");

    const resting = await style(disabled);
    await disabled.hover({ force: true });
    const hovered = await style(disabled);
    const restingEnabled = await style(enabled);
    await enabled.hover();
    const hoveredEnabled = await style(enabled);

    // Guard: hovering an enabled item changes its background, so the check below can fail.
    expect(hoveredEnabled.background).not.toBe(restingEnabled.background);
    expect(resting.opacity).toBeLessThan(1);
    expect(hovered.background).toBe(resting.background);
  });
});
