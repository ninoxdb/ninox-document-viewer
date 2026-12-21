import type { Locator, Page } from "@playwright/test";
import { files } from "./support/files";
import { expect, test } from "./fixtures";
import { ViewerPage } from "./pages/ViewerPage";

const DESKTOP = { width: 1280, height: 800 };
// Re-measured on chromium (titlebar=0) with six tabs (spec AP4.1): the tab row is the
// viewport minus 232 px of head buttons. Six icon-only tabs need 260 px, English labels 416 px (up
// to a 768 px viewport; 488 px on desktop), German labels ~724 px. Below 260 px the tabs become one
// dropdown.
// Row 288 px: icons fit, English labels do not.
const NARROW = { width: 520, height: 800 };
// Row 488 px: English labels fit, German labels do not. Up to 768 px (mobile layout) the left rail,
// a second tablist, is hidden.
const EN_FITS_DE_DOES_NOT = { width: 720, height: 800 };

// spec AP4.1: "Fill & Sign" sits between Insert and Forms.
const TABS = ["View", "Annotate", "Draw", "Insert", "Fill & Sign", "Forms"] as const;
const DE_TABS = [
  "Ansicht",
  "Kommentieren",
  "Zeichnen",
  "Einfügen",
  "Ausfüllen & Unterschreiben",
  "Formulare",
];

// Embedded layout (`titleBar={false}`): the tab row shares its line with the head buttons.
test.describe("ribbon tabs in the embedded layout", () => {
  let viewer: ViewerPage;

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    viewer = new ViewerPage(page);
    await viewer.goto("/?titlebar=0");
  });

  /** Opens a PDF through the main menu (no title bar) and waits for its first page. */
  async function openPdf() {
    await viewer.chooseFiles(() => viewer.chooseFromMainMenu("Open file"), files.text);
    await expect(viewer.pageRegion(1)).toBeVisible();
  }

  /** Picks an option of the "Menu tabs" setting through the main menu and closes the dialog. */
  async function chooseMenuTabs(option: "Labels" | "Icons" | "Both") {
    await viewer.chooseFromMainMenu("Settings");
    const dialog = viewer.dialog("Settings");
    const group = dialog.getByRole("radiogroup", { name: "Menu tabs" });
    await expect(group.getByRole("radio", { name: option })).toBeVisible();
    await group.getByRole("radio", { name: option }).click();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toBeHidden();
  }

  function tablist(page: Page): Locator {
    return page.getByRole("tablist");
  }

  /** Every tab lies fully inside the tab row (no clipped or unreachable tab). */
  async function expectTabsInsideRow(page: Page) {
    const row = await tablist(page).boundingBox();
    expect(row).not.toBeNull();
    for (const tab of await page.getByRole("tab").all()) {
      const box = await tab.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(row!.x - 0.5);
      expect(box!.x + box!.width).toBeLessThanOrEqual(row!.x + row!.width + 0.5);
    }
  }

  async function expectIconOnly(page: Page, names: readonly string[]) {
    for (const name of names) {
      const tab = page.getByRole("tab", { name, exact: true });
      await expect(tab).toHaveText("");
      await expect(tab.locator("svg")).toBeVisible();
    }
    await expectTabsInsideRow(page);
  }

  async function expectLabels(page: Page, names: readonly string[]) {
    for (const name of names) {
      await expect(page.getByRole("tab", { name, exact: true })).toHaveText(name);
    }
  }

  for (const mode of ["Labels", "Both"] as const) {
    test(`falls back to icon-only tabs when "${mode}" does not fit and returns when it does`, async ({
      page,
    }) => {
      await openPdf();
      if (mode !== "Labels") await chooseMenuTabs(mode); // labels is the default
      await expectLabels(page, TABS);

      await page.setViewportSize(NARROW);
      await expectIconOnly(page, TABS);

      await page.setViewportSize(DESKTOP);
      await expectLabels(page, TABS);
      await expectTabsInsideRow(page);
    });
  }

  test("keeps the tab row stable after falling back", async ({ page }) => {
    await openPdf();
    await page.setViewportSize(NARROW);
    await expectIconOnly(page, TABS);

    const mutations = await tablist(page).evaluate(
      (el) =>
        new Promise<number>((resolve) => {
          let count = 0;
          const observer = new MutationObserver((records) => (count += records.length));
          observer.observe(el, {
            subtree: true,
            childList: true,
            attributes: true,
            characterData: true,
          });
          let frames = 0;
          const tick = () => {
            if (++frames < 8) return requestAnimationFrame(tick);
            count += observer.takeRecords().length;
            observer.disconnect();
            resolve(count);
          };
          requestAnimationFrame(tick);
        }),
    );

    expect(mutations).toBe(0);
  });

  test("re-evaluates the fit when the language changes without a resize", async ({ page }) => {
    await openPdf();
    await page.setViewportSize(EN_FITS_DE_DOES_NOT);
    await expectLabels(page, TABS);

    await viewer.chooseFromMainMenu("Settings");
    await viewer
      .dialog("Settings")
      .getByRole("combobox", { name: "Language" })
      .selectOption({ label: "Deutsch" });
    await page
      .getByRole("dialog", { name: "Einstellungen" })
      .getByRole("button", { name: "Fertig" })
      .click();
    await expectIconOnly(page, DE_TABS);

    // The UI is German now, so the ViewerPage helpers (English names) do not match.
    await page.getByRole("button", { name: "Hauptmenü", exact: true }).click();
    await page
      .getByRole("menu", { name: "Hauptmenü" })
      .getByRole("menuitem", { name: "Einstellungen" })
      .click();
    await viewer
      .dialog("Einstellungen")
      .getByRole("combobox", { name: "Sprache" })
      .selectOption({ label: "English (US)" });
    await page
      .getByRole("dialog", { name: "Settings" })
      .getByRole("button", { name: "Done" })
      .click();
    await expectLabels(page, TABS);
  });
});
