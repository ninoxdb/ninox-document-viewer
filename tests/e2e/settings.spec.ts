import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { storedSettings, writeStoredSettings } from "./support/storage";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

/** Background of the document area (`--ndv-canvas`) per design and theme. */
const CANVAS = {
  classicLight: "rgb(231, 234, 242)",
  classicDark: "rgb(15, 18, 24)",
  modernLight: "rgb(236, 236, 240)",
  modernDark: "rgb(15, 16, 19)",
} as const;

async function openSettings(viewer: ViewerPage) {
  await viewer.topBarButton("Settings").click();
  const dialog = viewer.dialog("Settings");
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe("settings", () => {
  test.use({ colorScheme: "light" });

  test("settings dialog has no serious a11y violations", async ({ viewer, page }) => {
    await openSettings(viewer);
    await expectNoSeriousA11yViolations(page, "dialog[open]");
  });

  test("switches between the Classic and Modern designs", async ({ viewer, page }) => {
    const main = page.getByRole("main");
    await expect(main).toHaveCSS("background-color", CANVAS.classicLight);
    const dialog = await openSettings(viewer);
    await expect(dialog.getByRole("radio", { name: "Classic" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await dialog.getByRole("radio", { name: "Modern" }).click();
    await expect(dialog.getByRole("radio", { name: "Modern" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(main).toHaveCSS("background-color", CANVAS.modernLight);
    await dialog.getByRole("radio", { name: "Classic" }).click();
    await expect(main).toHaveCSS("background-color", CANVAS.classicLight);
  });

  test("switches between light, dark and system theme", async ({ viewer, page }) => {
    const main = page.getByRole("main");
    const dialog = await openSettings(viewer);
    await expect(dialog.getByRole("radio", { name: "Light" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await dialog.getByRole("radio", { name: "Dark" }).click();
    await expect(main).toHaveCSS("background-color", CANVAS.classicDark);
    await dialog.getByRole("radio", { name: "Light" }).click();
    await expect(main).toHaveCSS("background-color", CANVAS.classicLight);

    await dialog.getByRole("radio", { name: "Match system" }).click();
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(main).toHaveCSS("background-color", CANVAS.classicDark);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(main).toHaveCSS("background-color", CANVAS.classicLight);
  });

  test("switches the language to German", async ({ viewer, page }) => {
    const dialog = await openSettings(viewer);
    await dialog.getByRole("combobox", { name: "Language" }).selectOption({ label: "Deutsch" });
    await expect(page.getByRole("dialog", { name: "Einstellungen" })).toBeVisible();
    await page
      .getByRole("dialog", { name: "Einstellungen" })
      .getByRole("button", { name: "Fertig" })
      .click();
    await expect(viewer.topBar.getByRole("button", { name: "Datei öffnen" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Dokument hier ablegen" })).toBeVisible();
    await viewer.chooseFiles(
      () => viewer.topBar.getByRole("button", { name: "Datei öffnen" }).click(),
      files.text,
    );
    await expect(page.getByRole("region", { name: "Seite 1", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Kommentieren" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  test("offers every UI language", async ({ viewer }) => {
    const dialog = await openSettings(viewer);
    const language = dialog.getByRole("combobox", { name: "Language" });
    await expect(language.getByRole("option")).toHaveText([
      "Automatic",
      "English (US)",
      "English (UK)",
      "Deutsch",
      "Español",
      "Français",
      "Italiano",
      "Català",
      "Polski",
      "Русский",
      "简体中文",
      "繁體中文",
    ]);
    await expect(language).toHaveValue("auto");
  });

  test("switches the language to Spanish", async ({ viewer, page }) => {
    const dialog = await openSettings(viewer);
    await dialog.getByRole("combobox", { name: "Language" }).selectOption({ label: "Español" });
    const spanish = page.getByRole("dialog", { name: "Configuración" });
    await expect(spanish).toBeVisible();
    await expectNoSeriousA11yViolations(page, "dialog[open]");
    await spanish.getByRole("button", { name: "Listo" }).click();
    await expect(page.getByRole("heading", { name: "Suelte un documento aquí" })).toBeVisible();
    await viewer.chooseFiles(
      () => viewer.topBar.getByRole("button", { name: "Abrir archivo" }).click(),
      files.text,
    );
    await expect(page.getByRole("region", { name: "Página 1", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Anotar" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  test("switches the language to British English", async ({ viewer, page }) => {
    const dialog = await openSettings(viewer);
    await dialog
      .getByRole("combobox", { name: "Language" })
      .selectOption({ label: "English (UK)" });
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(page.locator(".ndv")).toHaveAttribute("lang", "en-GB");
    await viewer.openDocument(files.text, 3);
    await expect(viewer.pagesPanelButton("Rotate anticlockwise")).toBeVisible();
  });

  test("keeps the settings after a reload without using cookies", async ({
    viewer,
    page,
    context,
  }) => {
    const dialog = await openSettings(viewer);
    await dialog.getByRole("radio", { name: "Modern" }).click();
    await dialog.getByRole("radio", { name: "Dark" }).click();
    await dialog.getByRole("combobox", { name: "Language" }).selectOption({ label: "Deutsch" });
    await page
      .getByRole("dialog", { name: "Einstellungen" })
      .getByRole("textbox", { name: /Ihr Name/ })
      .fill("E2E Author");
    await page
      .getByRole("dialog", { name: "Einstellungen" })
      .getByRole("button", { name: "Fertig" })
      .click();
    // Settings are written to IndexedDB shortly after the last change; wait for that before reloading.
    await expect
      .poll(() => storedSettings(page))
      .toMatchObject({ design: "modern", theme: "dark", locale: "de-DE", author: "E2E Author" });

    await page.reload();
    await expect(
      page.getByRole("banner").getByRole("button", { name: "Datei öffnen" }),
    ).toBeVisible();
    await expect(page.getByRole("main")).toHaveCSS("background-color", CANVAS.modernDark);
    await page.getByRole("banner").getByRole("button", { name: "Einstellungen" }).click();
    const reopened = page.getByRole("dialog", { name: "Einstellungen" });
    await expect(reopened.getByRole("radio", { name: "Modern" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(reopened.getByRole("radio", { name: "Dunkel" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(reopened.getByRole("textbox", { name: /Ihr Name/ })).toHaveValue("E2E Author");

    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => document.cookie)).toBe("");
  });

  test("switches the menu tabs between labels, icons and both and keeps the choice after a reload", async ({
    viewer,
    page,
  }) => {
    await viewer.openDocument(files.text);
    // The Tool buttons group offers the same three options.
    const group = (await openSettings(viewer)).getByRole("radiogroup", { name: "Menu tabs" });
    await expect(group).toBeVisible();
    await expect(group.getByRole("radio", { name: "Labels" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(viewer.ribbonTab("View")).toHaveText("View");

    await group.getByRole("radio", { name: "Icons" }).click();
    await expect(group.getByRole("radio", { name: "Icons" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(viewer.ribbonTab("View")).toHaveText("");
    await expect(viewer.ribbonTab("View")).toHaveAttribute("aria-label", "View");

    await group.getByRole("radio", { name: "Both" }).click();
    await expect(viewer.ribbonTab("View")).toHaveText("View");
    await expect(viewer.ribbonTab("View").locator("svg")).toBeVisible();

    await group.getByRole("radio", { name: "Icons" }).click();
    await expect.poll(() => storedSettings(page)).toMatchObject({ ribbonTabs: "icons" });

    await page.reload();
    await viewer.openDocument(files.text);
    await expect(viewer.ribbonTab("View")).toHaveText("");
    await viewer.topBarButton("Settings").click();
    await expect(
      viewer
        .dialog("Settings")
        .getByRole("radiogroup", { name: "Menu tabs" })
        .getByRole("radio", { name: "Icons" }),
    ).toHaveAttribute("aria-checked", "true");
  });

  test("resets the settings but keeps the author name", async ({ viewer, page }) => {
    const dialog = await openSettings(viewer);
    await dialog.getByRole("radio", { name: "Modern" }).click();
    await dialog.getByRole("radio", { name: "Dark" }).click();
    await dialog
      .getByRole("textbox", { name: "Your name (shown on comments)" })
      .fill("Kept Author");
    await dialog.getByRole("button", { name: "Reset settings" }).click();
    await expect(dialog.getByRole("radio", { name: "Classic" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(dialog.getByRole("radio", { name: "Light" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(
      dialog.getByRole("textbox", { name: "Your name (shown on comments)" }),
    ).toHaveValue("Kept Author");
    await expect(page.getByRole("main")).toHaveCSS("background-color", CANVAS.classicLight);
  });

  test("uses the author name for new comments", async ({ viewer }) => {
    const dialog = await openSettings(viewer);
    await dialog
      .getByRole("textbox", { name: "Your name (shown on comments)" })
      .fill("Comment Author");
    await dialog.getByRole("button", { name: "Done" }).click();
    await viewer.openDocument(files.text, 3);
    await viewer.selectTool("Draw", "Rectangle");
    await viewer.dragOnPage(1, [
      [0.2, 0.2],
      [0.4, 0.3],
    ]);
    await viewer.expectAnnotationCount(1);
    await expect(viewer.commentCards.first().getByText("Comment Author")).toBeVisible();
  });
});

test.describe("language from the browser", () => {
  test.use({ locale: "it-IT" });

  // The viewer fixture waits for the English start screen, so these tests load the app themselves.
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Trascinare qui un documento" })).toBeVisible();
  });

  test("starts in Italian and has no serious a11y violations", async ({ page }) => {
    await page.getByRole("banner").getByRole("button", { name: "Impostazioni" }).click();
    const dialog = page.getByRole("dialog", { name: "Impostazioni" });
    await expect(dialog.getByRole("combobox", { name: "Lingua" })).toHaveValue("auto");
    await expectNoSeriousA11yViolations(page, "dialog[open]");
  });

  test("keeps a chosen language after a reload", async ({ page }) => {
    await page.getByRole("banner").getByRole("button", { name: "Impostazioni" }).click();
    await page
      .getByRole("dialog", { name: "Impostazioni" })
      .getByRole("combobox", { name: "Lingua" })
      .selectOption({ label: "English (US)" });
    await expect.poll(() => storedSettings(page)).toMatchObject({ locale: "en-US" });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Drop a document here" })).toBeVisible();
  });
});

test.describe("regional language from the browser", () => {
  test.use({ locale: "fr-CA" });

  test("starts Canadian French browsers in French", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Déposez un document ici" })).toBeVisible();
    await expect(page.locator(".ndv")).toHaveAttribute("lang", "fr-FR");
    await page.getByRole("banner").getByRole("button", { name: "Paramètres" }).click();
    await expect(page.getByRole("dialog", { name: "Paramètres" })).toBeVisible();
    await expectNoSeriousA11yViolations(page, "dialog[open]");
  });
});

test.describe("language stored by an older version", () => {
  test.use({ locale: "de-DE" });

  test("loads a stored English choice as American English", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Dokument hier ablegen" })).toBeVisible();
    await writeStoredSettings(page, { locale: "en" });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Drop a document here" })).toBeVisible();
    await page.getByRole("banner").getByRole("button", { name: "Settings" }).click();
    await expect(
      page.getByRole("dialog", { name: "Settings" }).getByRole("combobox", { name: "Language" }),
    ).toHaveValue("en-US");
  });
});

test.describe("accessibility of designs and themes", () => {
  for (const design of ["Classic", "Modern"] as const) {
    for (const theme of ["Light", "Dark"] as const) {
      test(`${design} ${theme.toLowerCase()} with a loaded document has no serious violations`, async ({
        viewer,
        page,
      }) => {
        const dialog = await openSettings(viewer);
        await dialog.getByRole("radio", { name: design }).click();
        await dialog.getByRole("radio", { name: theme }).click();
        await expectNoSeriousA11yViolations(page, "dialog[open]");
        await dialog.getByRole("button", { name: "Done" }).click();
        await viewer.openDocument(files.annotated, 1);
        await viewer.openRightTab("Comments");
        await expectNoSeriousA11yViolations(page);
        await viewer.openRightTab("Properties");
        await viewer.ribbonTab("Draw").click();
        await expectNoSeriousA11yViolations(page);
      });
    }
  }
});

test("keeps the tool, tool lock, menu tab and comments filter after a reload", async ({
  viewer,
  page,
}) => {
  await viewer.openDocument(files.text, 3);
  await viewer.selectTool("Draw", "Rectangle");
  await viewer.tool("Keep tool active").click();
  await viewer.openRightTab("Comments");
  await viewer.commentsFilter("Open").click();
  // Settings are written to IndexedDB shortly after the last change; wait for that before reloading.
  await expect
    .poll(() => storedSettings(page))
    .toMatchObject({ tool: "square", toolLocked: true, ribbonTab: "draw", commentsFilter: "open" });

  await page.reload();
  await viewer.openDocument(files.text, 3);

  await expect(viewer.ribbonTab("Draw")).toHaveAttribute("aria-selected", "true");
  await expect(viewer.tool("Rectangle")).toHaveAttribute("aria-pressed", "true");
  await expect(viewer.tool("Keep tool active")).toHaveAttribute("aria-pressed", "true");
  await expect(viewer.commentsFilter("Open")).toHaveAttribute("aria-checked", "true");
});
