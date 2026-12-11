/**
 * spec-diff-inline DV1/DV2 end to end: Compare of a text version with "Show differences" shows the differences inside
 * one side-by-side merge view (version left, current text right) instead of a separate diff pane. The scenario of the
 * reported screenshot: a Markdown file whose current text has one added line.
 * The merge view's class names (`.cm-mergeView`, `.cm-merge-a`, `.cm-merge-b`, `.cm-changedLine`, `.cm-mergeSpacer`)
 * come from `@codemirror/merge` as named in the spec; there is no role or label for a marked line or a gap.
 */
import { installFakeVersioningHost, type FakeVersionEntry } from "./support/host";
import { storedSettings } from "./support/storage";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";
import type { Locator, Page } from "@playwright/test";

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 0, 2, 9, 0, 0);
const ENTRIES: FakeVersionEntry[] = [
  { n: 4, current: true, byName: "Anna Berg", at: T0 + 3 * DAY },
  { n: 3, current: false, byName: "Ben Kurz", at: T0 + 2 * DAY },
];

const LINES = Array.from({ length: 200 }, (_, i) => `line ${i}`);
const VERSION = `${LINES.join("\n")}\n`;
const CURRENT = `${[...LINES.slice(0, 3), "added line", ...LINES.slice(3)].join("\n")}\n`;
const CHANGED = `${LINES.map((line, i) => (i === 3 ? "changed line" : line)).join("\n")}\n`;

const merge = (page: Page) => page.locator(".cm-mergeView");
const left = (page: Page) => merge(page).locator(".cm-merge-a");
const right = (page: Page) => merge(page).locator(".cm-merge-b");
const line = (side: Locator, text: string) =>
  side.locator(".cm-line").filter({ hasText: new RegExp(`^${text}$`) });
const compareBar = (page: Page) =>
  page.getByRole("button", { name: "Exit compare" }).locator("xpath=..");
const toggle = (page: Page) => page.getByRole("button", { name: "Show differences" });

async function compareWithDifferences(viewer: ViewerPage, page: Page, current: string) {
  // The fake host is installed for the next load.
  await viewer.goto();
  await viewer.open({ name: "notes.md", mimeType: "text/markdown", buffer: Buffer.from(current) });
  await viewer.openRightTab("Versions");
  const row = viewer.rightSidebar
    .getByRole("tabpanel")
    .getByRole("listitem")
    .filter({ hasText: /\bVersion 3\b/ })
    .last();
  await row.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("button", { name: "Exit compare" })).toBeVisible();
  await toggle(page).click();
  await expect(merge(page)).toBeVisible();
}

/** Computed background of the element. */
const background = (locator: Locator) =>
  locator.evaluate((el) => getComputedStyle(el).backgroundColor);

/** A viewer theme token resolved to a computed colour inside the viewer root. */
const token = (page: Page, name: string) =>
  page
    .locator(".ndv")
    .first()
    .evaluate((root, variable) => {
      const probe = document.createElement("div");
      probe.style.background = `var(${variable})`;
      root.append(probe);
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return colour;
    }, name);

test.describe("Show differences inside the text panes (DV1, DV2)", () => {
  test.use({ viewport: { width: 1280, height: 720 }, colorScheme: "light" });

  test.beforeEach(async ({ page }) => {
    await installFakeVersioningHost(page, {
      versionPdf: Buffer.from(VERSION),
      versionName: "notes.md",
      entries: ENTRIES,
    });
  });

  test("one added line: green on the right, an aligned gap on the left, two columns only", async ({
    viewer,
    page,
  }) => {
    await compareWithDifferences(viewer, page, CURRENT);

    await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(compareBar(page).getByRole("status")).toHaveText(/^\s*1 change\s*$/);
    await expect(page.locator(".cm-content:visible")).toHaveCount(2);
    await expect(page.getByRole("table")).toHaveCount(0);
    await expect(page.getByText(/^Version 3 · .+ · Ben Kurz$/)).toBeVisible();
    await expect(page.getByText(/^Current version · 4 · .+ · Anna Berg$/)).toBeVisible();

    const added = line(right(page), "added line");
    await expect(added).toHaveClass(/\bcm-changedLine\b/);
    await expect(line(right(page), "line 4")).not.toHaveClass(/\bcm-changedLine\b/);
    // The gap on the left sits at the height of the added line, so the following lines stay aligned.
    const gap = left(page).locator(".cm-mergeSpacer").first();
    await expect(gap).toBeAttached();
    const [gapBox, addedBox] = [await gap.boundingBox(), await added.boundingBox()];
    expect(gapBox!.height).toBeGreaterThan(0);
    expect(Math.abs(gapBox!.y - addedBox!.y)).toBeLessThan(3);
    const [left4, right4] = [
      await line(left(page), "line 4").boundingBox(),
      await line(right(page), "line 4").boundingBox(),
    ];
    expect(Math.abs(left4!.y - right4!.y)).toBeLessThan(3);

    // Both viewer panes stay in the page but are not displayed: one visible child of the split.
    const split = page.locator(".ndv-split");
    await expect(split.locator(":scope > [hidden]")).toHaveCount(2);
    const displays = await split
      .locator(":scope > [hidden]")
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).display));
    expect(displays).toEqual(["none", "none"]);
    await expect(split.locator(":scope > *:visible")).toHaveCount(1);
  });

  test("both sides are read-only: typing changes nothing", async ({ viewer, page }) => {
    await compareWithDifferences(viewer, page, CURRENT);

    for (const side of [left(page), right(page)]) {
      await line(side, "line 5").click();
      await page.keyboard.type("zzz");
      await page.keyboard.press("Enter");
      // Delete, not Backspace: on a non-editable page macOS WebKit treats Backspace as "back" and leaves the page.
      await page.keyboard.press("Delete");
      await page.keyboard.press("Delete");
    }

    await expect(page.getByText("zzz")).toHaveCount(0);
    await expect(line(left(page), "line 5")).toHaveCount(1);
    await expect(line(right(page), "line 5")).toHaveCount(1);
    await expect(compareBar(page).getByRole("status")).toHaveText(/^\s*1 change\s*$/);

    // Off: the current text is unchanged as well.
    await toggle(page).click();
    await expect(merge(page)).toHaveCount(0);
    await expect(compareBar(page).getByRole("status")).toHaveCount(0);
    // notes.md opens in Preview, which comes back after off (DV5), so the two panes show their previews.
    await expect(page.getByRole("article", { name: "Markdown preview" })).toHaveCount(2);
    await expect(page.getByText("zzz")).toHaveCount(0);
  });

  test("scrolling one side scrolls the other, lines stay aligned", async ({ viewer, page }) => {
    await compareWithDifferences(viewer, page, CURRENT);
    const box = (await right(page).boundingBox())!;

    await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height, 400) / 2);
    await page.mouse.wheel(0, 2400);

    await expect
      .poll(async () => {
        const [a, b] = [
          await line(left(page), "line 150").boundingBox(),
          await line(right(page), "line 150").boundingBox(),
        ];
        return a && b ? Math.abs(a.y - b.y) : Infinity;
      })
      .toBeLessThan(3);
    await expect(line(left(page), "line 150")).toBeInViewport();
    await expect(line(right(page), "line 150")).toBeInViewport();
  });

  test("marked lines use the viewer's added and deleted colours, in light and dark mode", async ({
    viewer,
    page,
  }) => {
    // The default theme is Light; "Match system" lets the emulated OS scheme switch it below. The
    // setting is stored, so it survives the reload in compareWithDifferences.
    await viewer.topBarButton("Settings").click();
    await viewer.dialog("Settings").getByRole("radio", { name: "Match system" }).click();
    await viewer.dialog("Settings").getByRole("button", { name: "Done" }).click();
    await expect.poll(() => storedSettings(page)).toMatchObject({ theme: "system" });
    await compareWithDifferences(viewer, page, CHANGED);
    const removed = line(left(page), "line 3");
    const added = line(right(page), "changed line");
    await expect(removed).toHaveClass(/\bcm-changedLine\b/);
    await expect(added).toHaveClass(/\bcm-changedLine\b/);

    const light = { removed: await background(removed), added: await background(added) };
    expect(light.removed).toBe(await token(page, "--ndv-code-deleted-bg"));
    expect(light.added).toBe(await token(page, "--ndv-code-added-bg"));

    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator(".ndv").first()).toHaveAttribute("data-theme", "dark");

    await expect.poll(() => background(added)).not.toBe(light.added);
    expect(await background(removed)).not.toBe(light.removed);
    expect(await background(removed)).toBe(await token(page, "--ndv-code-deleted-bg"));
    expect(await background(added)).toBe(await token(page, "--ndv-code-added-bg"));
  });
});
