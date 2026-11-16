import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { expect, test } from "./fixtures";
import { ViewerPage } from "./pages/ViewerPage";

// Hosts show the viewer under their own title bar (`titleBar={false}`).
test.describe("without title bar", () => {
  let viewer: ViewerPage;

  test.beforeEach(async ({ page }) => {
    viewer = new ViewerPage(page);
    await viewer.goto("/?titlebar=0");
  });

  /** Opens a PDF through the main menu and waits for its first page. */
  async function openPdf() {
    await viewer.chooseFiles(() => viewer.chooseFromMainMenu("Open file"), files.text);
    await expect(viewer.pageRegion(1)).toBeVisible();
  }

  test("offers open and settings in the main menu on the start screen", async ({ page }) => {
    await expect(viewer.topBar).toHaveCount(0);
    await viewer.mainMenuButton.click();
    await expect(viewer.mainMenu.getByRole("menuitem")).toHaveText(["Open fileCtrl+O", "Settings"]);
    await expectNoSeriousA11yViolations(page);
    await viewer.mainMenuItem("Settings").click();
    await expect(viewer.dialog("Settings")).toBeVisible();
  });

  test("moves the document actions of a PDF to the main menu", async ({ page }) => {
    await openPdf();
    await expect(viewer.topBar).toHaveCount(0);
    await viewer.mainMenuButton.click();
    await expect(viewer.mainMenu.getByRole("menuitem")).toHaveText([
      "Open fileCtrl+O",
      "Save as / ExportCtrl+S",
      "PrintCtrl+P",
      "Settings",
    ]);
    await expectNoSeriousA11yViolations(page);

    await viewer.mainMenuItem("Save as / Export").click();
    await expect(viewer.mainMenu).toBeHidden();
    await expect(viewer.dialog("Save as / Export")).toBeVisible();
    await page.keyboard.press("Escape");

    await viewer.chooseFromMainMenu("Print");
    await expect(viewer.dialog("Print")).toBeVisible();
  });

  test("shows the panel and search toggles next to the ribbon tabs", async ({ page }) => {
    await openPdf();
    const toggle = (name: string) => page.getByRole("button", { name, exact: true });

    await expect(toggle("Toggle left panel")).toHaveAttribute("aria-pressed", "true");
    await toggle("Toggle left panel").click();
    await expect(viewer.leftSidebar).toBeHidden();

    await toggle("Toggle right panel").click();
    await expect(viewer.rightSidebar).toBeVisible();

    await toggle("Search").click();
    await expect(page.getByRole("searchbox", { name: "Search in document" })).toBeVisible();
  });

  test("works with the keyboard", async ({ page }) => {
    await openPdf();
    await viewer.mainMenuButton.focus();
    await page.keyboard.press("ArrowDown");
    await expect(viewer.mainMenuItem("Open file")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(viewer.mainMenuItem("Settings")).toBeFocused();
    await page.keyboard.press("Home");
    await expect(viewer.mainMenuItem("Open file")).toBeFocused();
    await page.keyboard.press("End");
    await expect(viewer.mainMenuItem("Settings")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(viewer.mainMenuItem("Open file")).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(viewer.mainMenu).toBeHidden();
    await expect(viewer.mainMenuButton).toBeFocused();
    await expect(viewer.mainMenuButton).toHaveAttribute("aria-expanded", "false");

    await page.keyboard.press("ArrowUp");
    await expect(viewer.mainMenuItem("Settings")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(viewer.dialog("Settings")).toBeVisible();
  });

  test("closes the menu on a click outside it", async () => {
    await openPdf();
    await viewer.mainMenuButton.click();
    await expect(viewer.mainMenu).toBeVisible();
    await viewer.pageRegion(1).click();
    await expect(viewer.mainMenu).toBeHidden();
  });

  test("puts the main menu into the bar of read-only formats", async ({ page }) => {
    await viewer.chooseFiles(() => viewer.chooseFromMainMenu("Open file"), files.docx);
    await expect(page.getByText("Word document — read only")).toBeVisible();
    await expect(page.getByRole("button", { name: "Export as PDF" })).toBeEnabled();
    const { download } = await viewer.download(() => viewer.chooseFromMainMenu("Save as / Export"));
    expect(download.suggestedFilename()).toBe("sample.pdf");
    await expectNoSeriousA11yViolations(page);
  });

  test("puts the main menu into the bar of text files", async ({ page }) => {
    await viewer.chooseFiles(() => viewer.chooseFromMainMenu("Open file"), files.markdown);
    await expect(page.getByRole("radiogroup", { name: "View", exact: true })).toBeVisible();
    await viewer.chooseFromMainMenu("Settings");
    await expect(viewer.dialog("Settings")).toBeVisible();
  });
});

test("shows the title bar and no main menu by default", async ({ viewer }) => {
  await expect(viewer.topBar).toBeVisible();
  await expect(viewer.mainMenuButton).toHaveCount(0);
});
