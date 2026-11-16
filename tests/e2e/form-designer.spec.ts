/**
 * spec-form-designer in a real browser:
 * - FD6: in design mode, a Select-tool drag from an empty spot of the page selects the fields it
 *   touches; dragging one of them moves both.
 * - FD1: the open option list of a combo box has the same, normal UI font size at zoom 100 % and
 *   200 %, while the field's own text doubles. A custom list is measured when one opens; otherwise
 *   the native `<option>` font (what Chromium's popup uses).
 *
 * The form fixture (595 × 842 pt) has the text field at x 200–420, y 750–774 and the check box at
 * x 200–218, y 670–688 (PDF points); page text labels sit at x 72. Fraction (0.05, 0.05) is empty.
 */
import { FORM_FIELDS } from "../fixtures/e2e/generate";
import { files } from "./support/files";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

async function designMode(viewer: ViewerPage) {
  await viewer.ribbonTab("Forms").click();
  await viewer.tool("Design mode").click();
  await expect(viewer.tool("Design mode")).toHaveAttribute("aria-pressed", "true");
  await viewer.tool("Select").click();
}

const px = (value: string) => parseFloat(value);

test.describe("form designer", () => {
  test("box-selects two fields in design mode and drags them together (FD6)", async ({
    viewer,
  }) => {
    await viewer.openDocument(files.form, 1);
    await designMode(viewer);
    const form = viewer.pageRegion(1);
    const text = form.getByRole("button", { name: FORM_FIELDS.text, exact: true });
    const check = form.getByRole("button", { name: FORM_FIELDS.checkbox, exact: true });
    const radio = form.getByRole("button", { name: FORM_FIELDS.radio, exact: true }).first();

    await viewer.dragOnPage(1, [
      [0.05, 0.05],
      [0.3, 0.15],
      [0.45, 0.22],
    ]);
    await expect(text).toHaveAttribute("aria-pressed", "true");
    await expect(check).toHaveAttribute("aria-pressed", "true");
    await expect(radio).toHaveAttribute("aria-pressed", "false");

    const before = { text: (await text.boundingBox())!, check: (await check.boundingBox())! };
    const radioBefore = (await radio.boundingBox())!;
    const page = viewer.page;
    await page.mouse.move(
      before.text.x + before.text.width / 2,
      before.text.y + before.text.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      before.text.x + before.text.width / 2 + 60,
      before.text.y + before.text.height / 2 + 40,
      { steps: 8 },
    );
    await page.mouse.up();

    const after = { text: (await text.boundingBox())!, check: (await check.boundingBox())! };
    expect(after.text.x - before.text.x).toBeCloseTo(60, 0);
    expect(after.text.y - before.text.y).toBeCloseTo(40, 0);
    expect(after.check.x - before.check.x).toBeCloseTo(60, 0);
    expect(after.check.y - before.check.y).toBeCloseTo(40, 0);
    expect((await radio.boundingBox())!.x).toBeCloseTo(radioBefore.x, 0);
  });

  test("the combo box's option list keeps the UI font size at every zoom (FD1)", async ({
    viewer,
  }) => {
    await viewer.openDocument(files.form, 1);
    const combo = viewer.pageRegion(1).getByRole("combobox", { name: FORM_FIELDS.combo });

    async function measure() {
      const field = px(await combo.evaluate((el) => getComputedStyle(el).fontSize));
      await combo.click();
      const custom = viewer.page
        .getByRole("listbox")
        .filter({ has: viewer.page.getByRole("option", { name: FORM_FIELDS.comboOptions[1] }) });
      const option =
        (await custom.count()) > 0
          ? custom.getByRole("option", { name: FORM_FIELDS.comboOptions[1] })
          : combo.locator("option", { hasText: FORM_FIELDS.comboOptions[1] });
      const list = px(await option.evaluate((el) => getComputedStyle(el).fontSize));
      await viewer.page.keyboard.press("Escape");
      return { field, list };
    }

    await viewer.zoomSelect.selectOption("1");
    const at100 = await measure();
    await viewer.zoomSelect.selectOption("2");
    await expect
      .poll(async () => px(await combo.evaluate((el) => getComputedStyle(el).fontSize)))
      .toBeCloseTo(at100.field * 2, 0);
    const at200 = await measure();

    expect(at200.list).toBe(at100.list);
    expect(at200.list).toBeGreaterThanOrEqual(10);
    expect(at200.list).toBeLessThanOrEqual(16);
    expect(at200.list).toBeLessThan(at200.field);
  });
});
