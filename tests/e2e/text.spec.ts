import { makeLongMarkdown, SAMPLE_MARKDOWN, SAMPLE_PYTHON } from "../fixtures/text/factories";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { storedSettings } from "./support/storage";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";
import type { Locator, Page } from "@playwright/test";

const editor = (page: Page) => page.getByRole("textbox", { name: "Text editor" });
const preview = (page: Page) => page.getByRole("article", { name: "Markdown preview" });
const sourcePane = (page: Page) => page.getByTestId("text-source");

const FOLDABLE_MARKDOWN = "# One\n\nalpha\n\n## Two\n\nbeta\n\n# Three\n\ngamma\n";
const FOLDABLE_JSON =
  '{\n  "name": "demo",\n  "items": {\n    "first": 1,\n    "second": 2\n  }\n}\n';

/** The editor's text; the editor renders one element per line. */
function editorText(page: Page): Promise<string> {
  return editor(page).evaluate((el) =>
    Array.from(el.querySelectorAll(".cm-line"), (line) => line.textContent).join("\n"),
  );
}

/** Replaces the editor's text by selecting everything and typing over it. */
async function replaceText(page: Page, text: string): Promise<void> {
  await editor(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}

async function openText(viewer: ViewerPage, name: string, text: string): Promise<void> {
  await viewer.open({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
  await expect(viewer.topBar.getByText(name)).toBeVisible();
  // The editor loads its grammar first; fold commands need it in place.
  await expect(
    viewer.page.getByRole("textbox", { name: "Text editor", includeHidden: true }),
  ).toBeAttached();
}

/** Distance from the top of the element's scrolling pane to the element, in CSS pixels. */
function offsetInPane(locator: Locator): Promise<number> {
  return locator.evaluate((el) => {
    let pane = el.parentElement;
    while (pane && getComputedStyle(pane).overflowY !== "auto") pane = pane.parentElement;
    return el.getBoundingClientRect().top - pane!.getBoundingClientRect().top;
  });
}

/** Scrolls the element's pane so the element sits at the pane's top edge. */
async function scrollToTop(locator: Locator): Promise<void> {
  await locator.evaluate((el) => {
    let pane = el.parentElement;
    while (pane && getComputedStyle(pane).overflowY !== "auto") pane = pane.parentElement;
    pane!.scrollTop += el.getBoundingClientRect().top - pane!.getBoundingClientRect().top;
  });
}

async function openLongMarkdownInSplitView(viewer: ViewerPage, page: Page): Promise<void> {
  await viewer.open({
    name: "long.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(makeLongMarkdown(60)),
  });
  await page.getByRole("radio", { name: "Split" }).click();
  await expect(editor(page).getByText("## Section 1", { exact: true })).toBeVisible();
  await expect(preview(page).getByRole("heading", { name: "Section 60" })).toBeAttached();
}

/**
 * Scrolls the source pane until the line is rendered (the editor only renders lines near its
 * viewport), then puts it at the pane's top edge.
 */
async function scrollSourceLineToTop(page: Page, text: string): Promise<void> {
  const line = editor(page).getByText(text, { exact: true });
  for (let step = 0; step < 100 && (await line.count()) === 0; step++) {
    await editor(page).evaluate((el) => {
      let pane = el.parentElement;
      while (pane && getComputedStyle(pane).overflowY !== "auto") pane = pane.parentElement;
      pane!.scrollTop += pane!.clientHeight / 2;
    });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  }
  await scrollToTop(line);
}

test.describe("Text files", () => {
  test("shows a Markdown file as a rendered preview", async ({ viewer, page }) => {
    await viewer.open(files.markdown);

    await expect(
      preview(page).getByRole("heading", { name: "Project notes", level: 1 }),
    ).toBeVisible();
    await expect(preview(page).getByRole("listitem")).toHaveCount(2);
    await expect(preview(page).getByRole("table")).toBeVisible();
    await expect(preview(page).getByText("const total = 42;")).toBeVisible();
    await expect(page.getByRole("radio", { name: "Preview" })).toBeChecked();
    await expect(viewer.topBar.getByText("notes.md")).toBeVisible();
    // No PDF tools for text files.
    await expect(viewer.ribbonTab("Annotate")).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
  });

  test("edits the Markdown source and shows the change in the preview", async ({
    page,
    viewer,
  }) => {
    await viewer.open(files.markdown);
    await page.getByRole("radio", { name: "Source" }).click();
    await expect.poll(() => editorText(page)).toBe(SAMPLE_MARKDOWN);

    await replaceText(page, `${SAMPLE_MARKDOWN}\n\nAdded paragraph`);
    await page.getByRole("radio", { name: "Preview" }).click();

    await expect(preview(page).getByText("Added paragraph")).toBeVisible();
  });

  test("split view shows source and preview side by side and updates the preview while typing", async ({
    viewer,
    page,
  }) => {
    await viewer.open(files.markdown);

    await page.getByRole("radio", { name: "Split" }).click();

    await expect.poll(() => editorText(page)).toBe(SAMPLE_MARKDOWN);
    await expect(preview(page).getByRole("heading", { name: "Project notes" })).toBeVisible();
    const sourceBox = (await editor(page).boundingBox())!;
    const previewBox = (await preview(page).boundingBox())!;
    expect(sourceBox.x + sourceBox.width).toBeLessThanOrEqual(previewBox.x + 1);
    await replaceText(page, "# Live update\n");
    await expect(preview(page).getByRole("heading", { name: "Live update" })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });

  test("view options are icon buttons with accessible names and tooltips", async ({
    viewer,
    page,
  }) => {
    await viewer.open(files.markdown);

    for (const name of ["Source", "Preview", "Split"]) {
      const option = page.getByRole("radio", { name });
      await expect(option).toHaveText("");
      await option.hover();
      await expect(viewer.tooltip).toHaveText(name);
    }
  });

  test("split view scrolls the preview to the section at the top of the source", async ({
    viewer,
    page,
  }) => {
    await openLongMarkdownInSplitView(viewer, page);
    const heading = preview(page).getByRole("heading", { name: "Section 30" });

    await editor(page).hover();
    await scrollSourceLineToTop(page, "## Section 30");

    await expect.poll(async () => Math.abs(await offsetInPane(heading))).toBeLessThan(6);
  });

  test("split view scrolls the source to the section at the top of the preview", async ({
    viewer,
    page,
  }) => {
    await openLongMarkdownInSplitView(viewer, page);
    const sourceLine = editor(page).getByText("## Section 45", { exact: true });
    const heading = preview(page).getByRole("heading", { name: "Section 45" });

    await preview(page).hover();
    await scrollToTop(heading);

    await expect.poll(async () => Math.abs(await offsetInPane(sourceLine))).toBeLessThan(6);
  });

  test("scroll sync can be turned off in split view", async ({ viewer, page }) => {
    await openLongMarkdownInSplitView(viewer, page);
    const sync = page.getByRole("button", { name: "Sync scrolling" });
    await expect(sync).toHaveAttribute("aria-pressed", "true");
    const firstHeading = preview(page).getByRole("heading", { name: "Section 1", exact: true });
    const before = await offsetInPane(firstHeading);

    await sync.click();
    await expect(sync).toHaveAttribute("aria-pressed", "false");
    await editor(page).hover();
    await scrollSourceLineToTop(page, "## Section 30");
    // Give a sync (if any) two frames to happen before checking the preview did not move.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );

    expect(await offsetInPane(firstHeading)).toBe(before);
  });

  test("the scroll sync toggle is only shown in split view", async ({ viewer, page }) => {
    await viewer.open(files.markdown);
    const sync = page.getByRole("button", { name: "Sync scrolling" });

    await expect(sync).toHaveCount(0);
    await page.getByRole("radio", { name: "Split" }).click();
    await expect(sync).toBeVisible();
  });

  test("remembers the Markdown view and scroll sync setting in the next session", async ({
    viewer,
    page,
  }) => {
    await viewer.open(files.markdown);
    await page.getByRole("radio", { name: "Split" }).click();
    await page.getByRole("button", { name: "Sync scrolling" }).click();
    await expect
      .poll(() => storedSettings(page))
      .toMatchObject({ markdownView: "split", markdownScrollSync: false });

    await page.reload();
    await viewer.open(files.markdown);

    await expect(page.getByRole("radio", { name: "Split" })).toBeChecked();
    await expect(page.getByRole("button", { name: "Sync scrolling" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  test("shows line numbers on request and remembers the choice in the next session", async ({
    viewer,
    page,
  }) => {
    await viewer.open(files.code);
    const toggle = page.getByRole("button", { name: "Line numbers" });
    const lastLineNumber = sourcePane(page).getByText("5", { exact: true });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(lastLineNumber).toHaveCount(0);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(lastLineNumber).toBeVisible();
    await expect.poll(() => storedSettings(page)).toMatchObject({ textLineNumbers: true });

    await page.reload();
    await viewer.open(files.code);
    await expect(lastLineNumber).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
  });

  test("folds and unfolds a JSON object from the gutter", async ({ viewer, page }) => {
    await openText(viewer, "data.json", FOLDABLE_JSON);
    const nested = editor(page).getByText('"first": 1,', { exact: true });
    await expect(nested).toBeVisible();

    // The second visible fold marker belongs to the "items" object (the first to the root object).
    await sourcePane(page)
      .getByTitle("Fold line", { exact: true })
      .filter({ visible: true })
      .nth(1)
      .click();
    await expect(nested).toHaveCount(0);
    await expect(editor(page).getByText('"name": "demo",', { exact: true })).toBeVisible();

    await sourcePane(page)
      .getByTitle("Unfold line", { exact: true })
      .filter({ visible: true })
      .click();
    await expect(nested).toBeVisible();
  });

  test("collapse all and expand all fold every JSON object", async ({ viewer, page }) => {
    await openText(viewer, "data.json", FOLDABLE_JSON);
    const name = editor(page).getByText('"name": "demo",', { exact: true });

    await page.getByRole("button", { name: "Collapse all" }).click();
    await expect(name).toHaveCount(0);
    await expect(editor(page).getByTitle("unfold", { exact: true })).toHaveCount(1);

    await page.getByRole("button", { name: "Expand all" }).click();
    await expect(name).toBeVisible();
    await expect(editor(page).getByText('"first": 1,', { exact: true })).toBeVisible();
  });

  test("folds a Markdown heading section in the source", async ({ viewer, page }) => {
    await openText(viewer, "sections.md", FOLDABLE_MARKDOWN);
    await page.getByRole("radio", { name: "Source" }).click();
    await expect(editor(page).getByText("alpha", { exact: true })).toBeVisible();

    await sourcePane(page)
      .getByTitle("Fold line", { exact: true })
      .filter({ visible: true })
      .first()
      .click();

    await expect(editor(page).getByText("alpha", { exact: true })).toHaveCount(0);
    await expect(editor(page).getByText("## Two", { exact: true })).toHaveCount(0);
    await expect(editor(page).getByText("# Three", { exact: true })).toBeVisible();
  });

  test("collapses and expands a Markdown section in the preview", async ({ viewer, page }) => {
    await openText(viewer, "sections.md", FOLDABLE_MARKDOWN);
    await page.getByRole("radio", { name: "Preview" }).click();
    const toggle = preview(page).getByRole("button", { name: "One" });
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    // The fold button is not part of the heading's name.
    await expect(preview(page).getByRole("heading", { name: "One", exact: true })).toBeVisible();

    await toggle.click();
    await expect(preview(page).getByText("alpha")).toBeHidden();
    await expect(preview(page).getByRole("heading", { name: "Two" })).toBeHidden();
    await expect(preview(page).getByText("gamma")).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(preview(page).getByText("alpha")).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expectNoSeriousA11yViolations(page);
  });

  test("collapse all and expand all act on source and preview in split view", async ({
    viewer,
    page,
  }) => {
    await openText(viewer, "sections.md", FOLDABLE_MARKDOWN);
    await page.getByRole("radio", { name: "Split" }).click();
    const sourceAlpha = editor(page).getByText("alpha", { exact: true });
    const previewAlpha = preview(page).getByText("alpha");
    await expect(sourceAlpha).toBeVisible();
    await expect(previewAlpha).toBeVisible();

    await page.getByRole("button", { name: "Collapse all" }).click();
    await expect(sourceAlpha).toHaveCount(0);
    await expect(previewAlpha).toBeHidden();
    await expect(preview(page).getByText("gamma")).toBeHidden();

    await page.getByRole("button", { name: "Expand all" }).click();
    await expect(sourceAlpha).toBeVisible();
    await expect(previewAlpha).toBeVisible();
  });

  test("plain text has no fold controls", async ({ viewer, page }) => {
    await openText(viewer, "notes.txt", "just text\n");

    await expect(page.getByRole("button", { name: "Collapse all" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Line numbers" })).toBeVisible();
  });

  test("source view hides the preview and preview view hides the source", async ({
    viewer,
    page,
  }) => {
    await viewer.open(files.markdown);

    await page.getByRole("radio", { name: "Source" }).click();
    await expect(editor(page)).toBeVisible();
    await expect(preview(page)).toHaveCount(0);

    await page.getByRole("radio", { name: "Preview" }).click();
    await expect(preview(page)).toBeVisible();
    await expect(editor(page)).toBeHidden();
  });

  test("highlights the syntax of a code file", async ({ viewer, page }) => {
    await viewer.open(files.code);

    await expect(page.getByText("Python", { exact: true })).toBeVisible();
    await expect.poll(() => editorText(page)).toBe(SAMPLE_PYTHON);
    // Keywords, strings and comments are separate tokens.
    await expect(editor(page).getByText("def", { exact: true })).toBeVisible();
    await expect(editor(page).getByText('"sum"', { exact: true })).toBeVisible();
    await expect(editor(page).getByText("# Adds two numbers.", { exact: true })).toBeVisible();
    await expect(page.getByRole("radiogroup", { name: "View" })).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
  });

  test("typing updates the highlighted text", async ({ viewer, page }) => {
    await viewer.open(files.code);
    await editor(page).click();
    await page.keyboard.press("ControlOrMeta+Home");

    await page.keyboard.type("# edited\n");

    await expect.poll(() => editorText(page)).toBe(`# edited\n${SAMPLE_PYTHON}`);
    await expect(editor(page).getByText("# edited", { exact: true })).toBeVisible();
  });

  test("saving downloads the edited file under its name and clears the unsaved marker", async ({
    viewer,
    page,
  }) => {
    await viewer.open(files.markdown);
    await page.getByRole("radio", { name: "Source" }).click();
    const unsaved = viewer.topBar.getByRole("img", { name: "Unsaved changes" });
    await expect(unsaved).toHaveCount(0);

    await replaceText(page, "# Changed\n");
    await expect(unsaved).toBeVisible();
    const { download, bytes } = await viewer.download(() => viewer.saveButton.click());

    expect(download.suggestedFilename()).toBe("notes.md");
    expect(new TextDecoder().decode(bytes)).toBe("# Changed\n");
    await expect(unsaved).toHaveCount(0);
  });

  test("Ctrl+S in the editor saves and keeps CRLF line endings", async ({ viewer, page }) => {
    await viewer.open({
      name: "windows.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("one\r\ntwo\r\n"),
    });
    await expect.poll(() => editorText(page)).toBe("one\ntwo\n");

    await replaceText(page, "one\ntwo\nthree\n");
    const { download, bytes } = await viewer.download(() => editor(page).press("ControlOrMeta+s"));

    expect(download.suggestedFilename()).toBe("windows.txt");
    expect(new TextDecoder().decode(bytes)).toBe("one\r\ntwo\r\nthree\r\n");
  });

  test("opens UTF-8 content with an unknown extension as plain text", async ({ viewer, page }) => {
    await viewer.open({
      name: "notes.data",
      mimeType: "application/octet-stream",
      buffer: Buffer.from("Grüße aus Berlin\n"),
    });

    await expect(page.getByText("Plain text", { exact: true })).toBeVisible();
    await expect.poll(() => editorText(page)).toBe("Grüße aus Berlin\n");
  });

  test("shows raw HTML in Markdown as text", async ({ viewer, page }) => {
    await viewer.open({
      name: "unsafe.md",
      mimeType: "text/markdown",
      buffer: Buffer.from('<img src="x" onerror="window.__xss = 1">\n'),
    });

    await expect(preview(page).getByText('<img src="x" onerror="window.__xss = 1">')).toBeVisible();
    await expect(preview(page).getByRole("img")).toHaveCount(0);
  });

  test("opening another file replaces the text file", async ({ viewer }) => {
    await viewer.open(files.code);
    await expect(editor(viewer.page)).toBeVisible();

    await viewer.openDocument(files.text, 3);

    await expect(editor(viewer.page)).toHaveCount(0);
  });

  test("zooms the text with the status bar, which has no page navigation", async ({
    viewer,
    page,
  }) => {
    await viewer.open(files.code);
    await expect(editor(page)).toBeVisible();
    // Text has no pages, so there is nothing to navigate or fit.
    await expect(viewer.pageInput).toHaveCount(0);
    await expect(viewer.zoomSelect.getByRole("option", { name: "Fit width" })).toHaveCount(0);

    const fontSize = () => editor(page).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    const startPercent = await viewer.zoomPercent();
    const startSize = await fontSize();
    await viewer.statusButton("Zoom in").click();
    await expect.poll(() => viewer.zoomPercent()).toBeGreaterThan(startPercent);
    await expect.poll(fontSize).toBeGreaterThan(startSize);

    await viewer.zoomSelect.selectOption("2");
    await expect.poll(() => viewer.zoomPercent()).toBe(200);
    await expect.poll(fontSize).toBe(26);
  });
});

test.describe("Text files in dark mode", () => {
  test.use({ colorScheme: "dark" });

  test("highlighted code and the Markdown preview meet contrast requirements", async ({
    viewer,
    page,
  }) => {
    await viewer.open(files.code);
    await expect(editor(page).getByText("def", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Line numbers" }).click();
    await expectNoSeriousA11yViolations(page);

    await viewer.open(files.markdown);
    await expect(preview(page).getByRole("table")).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });
});

// Runs only on the phone-sized projects (see playwright.config.ts).
test.describe("Text files on phones @mobile", () => {
  test("split view stacks the source above the preview", async ({ viewer, page }) => {
    await viewer.open(files.markdown);

    await page.getByRole("radio", { name: "Split" }).click();

    await expect(preview(page).getByRole("heading", { name: "Project notes" })).toBeVisible();
    // The editor grows with its text inside a scrolling pane, so compare widths and top edges.
    const width = page.viewportSize()!.width;
    const sourceBox = (await editor(page).boundingBox())!;
    const previewBox = (await preview(page).boundingBox())!;
    expect(sourceBox.width).toBeGreaterThan(width * 0.85);
    expect(previewBox.width).toBeGreaterThan(width * 0.85);
    expect(previewBox.y).toBeGreaterThan(sourceBox.y);
    await expectNoSeriousA11yViolations(page);
  });
});
