import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { expect, test } from "./fixtures";
import type { Locator } from "@playwright/test";

/** WCAG contrast ratio of an element's text against the tooltip's background. */
async function contrastOnTooltip(tooltip: Locator, text: Locator): Promise<number> {
  return text.evaluate(
    (el, tip) => {
      const rgb = (color: string) =>
        color
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number);
      const luminance = (color: string) => {
        const [r, g, b] = rgb(color).map((c) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const fg = luminance(getComputedStyle(el).color);
      const bg = luminance(getComputedStyle(tip!).backgroundColor);
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    },
    await tooltip.elementHandle(),
  );
}

test.describe("tooltips", () => {
  test("shows the label and shortcut of a toolbar button on hover", async ({ viewer, page }) => {
    const button = viewer.openFileButton;
    const tooltip = page.locator(".nxdv-tooltip");
    // Firefox crashes the page when a tooltip popover opens on a page that axe has scanned as a
    // whole (in either order), so the page is scanned first and reloaded; the open tooltip is
    // scanned on its own below.
    await expectNoSeriousA11yViolations(page);
    await page.reload();
    await expect(viewer.emptyStateHeading).toBeVisible();
    await button.hover();
    await expect(tooltip).toHaveText("Open fileCtrl+O");
    await expect(tooltip.locator("kbd")).toHaveText("Ctrl+O");
    const buttonBox = (await button.boundingBox())!;
    const tipBox = (await tooltip.boundingBox())!;
    expect(tipBox.y).toBeGreaterThanOrEqual(buttonBox.y + buttonBox.height);
    await expect(button).toHaveAccessibleDescription("Open fileCtrl+O");
    // Contrast is excluded: axe measures the text against the page behind the top-layer tooltip.
    const tooltipScan = new AxeBuilder({ page: page as never })
      .include(".nxdv-tooltip")
      .disableRules(["color-contrast"]);
    expect((await tooltipScan.analyze()).violations).toEqual([]);
    expect(await contrastOnTooltip(tooltip, tooltip.locator("span"))).toBeGreaterThan(4.5);
    expect(await contrastOnTooltip(tooltip, tooltip.locator("kbd"))).toBeGreaterThan(4.5);

    await viewer.emptyStateHeading.hover();
    await expect(tooltip).toBeHidden();
    await expect(button).not.toHaveAttribute("aria-describedby");
  });

  test("shows the tooltip on keyboard focus and closes it with Escape", async ({
    viewer,
    page,
  }) => {
    // Focus moved right after a key press counts as keyboard focus (:focus-visible) in every
    // browser; WebKit does not move focus to buttons with Tab by default.
    await page.keyboard.press("Shift");
    await viewer.openFileButton.focus();
    await expect(viewer.tooltip).toHaveText("Open fileCtrl+O");
    await page.keyboard.press("Escape");
    await expect(viewer.tooltip).toBeHidden();
  });

  test("closes the tooltip when the button is clicked", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.statusButton("Zoom in").hover();
    await expect(viewer.tooltip).toHaveText("Zoom inCtrl++");
    await viewer.statusButton("Zoom in").click();
    await expect(viewer.tooltip).toBeHidden();
  });

  test("shows no tooltip for a tab whose text already says it", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.undoButton.hover();
    await expect(viewer.tooltip).toHaveText("UndoCtrl+Z");
    await viewer.ribbonTab("Draw").hover();
    await expect(viewer.tooltip).toBeHidden();
  });

  test("shows the tooltip of a disabled button", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await expect(viewer.undoButton).toBeDisabled();
    await viewer.undoButton.hover();
    await expect(viewer.tooltip).toHaveText("UndoCtrl+Z");
  });

  test("keeps the tooltip inside the window at the right edge", async ({ viewer, page }) => {
    await viewer.topBarButton("Settings").hover();
    await expect(viewer.tooltip).toHaveText("Settings");
    const tipBox = (await viewer.tooltip.boundingBox())!;
    expect(tipBox.x + tipBox.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });

  test("shows tooltips above a modal dialog", async ({ viewer }) => {
    await viewer.topBarButton("Settings").click();
    const dialog = viewer.dialog("Settings");
    await dialog.getByRole("radio", { name: "Dark" }).hover();
    await expect(viewer.tooltip).toHaveText("Dark");
    // In the top layer, which is painted above the modal dialog.
    expect(await viewer.tooltip.evaluate((el) => el.matches(":popover-open"))).toBe(true);
  });

  test("shows the full file name only when it is cut off", async ({ viewer, page }) => {
    const longName = `${"quarterly-report-with-a-very-long-name-".repeat(6)}final.pdf`;
    await viewer.openDocument(
      { name: longName, mimeType: "application/pdf", buffer: readFileSync(files.text) },
      3,
    );
    const fileName = viewer.topBar.getByText(longName);
    await fileName.hover();
    await expect(viewer.tooltip).toHaveText(longName);

    await viewer.openDocument(files.text, 3);
    // The first document also shows page 1 of 3, so wait for the swap: the top bar re-lays out
    // when the short name replaces the long one and would move the buttons under the pointer.
    await expect(viewer.topBar.getByText("text.pdf", { exact: true })).toBeVisible();
    await viewer.topBarButton("Settings").hover();
    await expect(viewer.tooltip).toHaveText("Settings");
    await page.getByText("text.pdf", { exact: true }).hover();
    await expect(viewer.tooltip).toBeHidden();
  });

  test("uses no native title tooltips in the viewer", async ({ viewer, page }) => {
    await viewer.openDocument(files.annotated, 1);
    await viewer.openRightTab("Comments");
    await expect(page.locator(".nxdv [title]")).toHaveCount(0);
  });

  test("names page thumbnails without a title attribute", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await expect(viewer.thumbnails).toHaveCount(3);
    await viewer.thumbnails.nth(1).hover();
    await expect(viewer.tooltip).toHaveText("Page 2");
  });
});
