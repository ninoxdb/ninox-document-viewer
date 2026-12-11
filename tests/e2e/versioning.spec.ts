/**
 * Spec V5, V7, V8 end to end: the Versions panel of a host with versioning, Open (read-only
 * version view, Back to current), Compare (side by side, falls back below 1024 px) and Restore
 * (confirm, host call). The host is the fake from `support/host.ts`.
 */
import { readFileSync } from "node:fs";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { installFakeVersioningHost, versioningCalls, type FakeVersionEntry } from "./support/host";
import { expect, test } from "./fixtures";

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 0, 2, 9, 0, 0);

const ENTRIES: FakeVersionEntry[] = [
  { n: 4, current: true, byName: "Anna Berg", at: T0 + 3 * DAY, restoredFrom: 2 },
  { n: 3, current: false, byName: "Ben Kurz", at: T0 + 2 * DAY, manual: true, comment: "draft" },
  { n: 2, current: false, byName: "", at: T0 + DAY },
  { n: 1, current: false, byName: "Anna Berg", at: T0 },
];

const VERSION_3_BAR = /Version 3 · .+ · Ben Kurz/;

test.beforeEach(async ({ page }) => {
  await installFakeVersioningHost(page, {
    versionPdf: readFileSync(files.annotated),
    entries: ENTRIES,
  });
});

test("opens, compares and restores an archived version", async ({ viewer, page }) => {
  await viewer.goto();
  await viewer.openDocument(files.text);

  await viewer.openRightTab("Versions");
  const panel = viewer.rightSidebar.getByRole("tabpanel");
  const row = (n: number) =>
    panel
      .getByRole("listitem")
      .filter({ hasText: new RegExp(`\\bVersion ${n}\\b`) })
      .last();
  await expect(row(3)).toContainText("Ben Kurz");
  await expect(row(3)).toContainText("draft");
  await expect(row(2)).toContainText("Unknown");
  await expectNoSeriousA11yViolations(page);

  // Open: read-only version view, then back to the current document.
  await row(3).getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByText(VERSION_3_BAR)).toBeVisible();
  expect((await versioningCalls(page))?.load).toEqual([3]);
  await page.getByRole("button", { name: "Back to current" }).click();
  await expect(page.getByText(VERSION_3_BAR)).toBeHidden();

  // Compare: both documents side by side; narrower than 1024 px falls back to the Open view.
  await row(3).getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("main")).toHaveCount(2);
  await page.setViewportSize({ width: 900, height: 720 });
  await expect(page.getByRole("main")).toHaveCount(1);
  await expect(page.getByText(VERSION_3_BAR)).toBeVisible();
  await expect(page.getByRole("button", { name: "Compare", exact: true })).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 720 });

  // Restore from the version bar, after the confirm dialog.
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toContainText("Restore version 3? The current state is kept as version 4.");
  await confirm.getByRole("button", { name: "Restore", exact: true }).click();
  await expect.poll(async () => (await versioningCalls(page))?.restore).toEqual([3]);
  await expect(row(5)).toContainText(/restored from 3/i);
});

test("compare fits both first pages into their panes and scrolls them independently", async ({
  viewer,
  page,
}) => {
  // A three-page version, so both panes can scroll.
  await installFakeVersioningHost(page, { versionPdf: readFileSync(files.text), entries: ENTRIES });
  await viewer.goto();
  await viewer.openDocument(files.text, 3);
  await viewer.openRightTab("Versions");
  await viewer.rightSidebar
    .getByRole("tabpanel")
    .getByRole("listitem")
    .filter({ hasText: /\bVersion 3\b/ })
    .last()
    .getByRole("button", { name: "Compare", exact: true })
    .click();

  const panes = page.getByRole("main");
  await expect(panes).toHaveCount(2);
  const [left, right] = [panes.nth(0), panes.nth(1)];
  await expect(page.getByText(/^Version 3 · .+ · Ben Kurz$/)).toBeVisible();
  await expect(page.getByText(/^Current version · 4 · .+ · Anna Berg$/)).toBeVisible();

  for (const pane of [left, right]) {
    const firstPage = pane.getByRole("region", { name: "Page 1", exact: true });
    await expect(firstPage).toBeVisible();
    await expect
      .poll(async () => (await firstPage.boundingBox())!.width)
      .toBeLessThan((await pane.boundingBox())!.width);
  }

  const pageInput = (pane: typeof left) =>
    pane.getByRole("group", { name: "Page", exact: true }).getByRole("textbox");
  await right.hover();
  await page.mouse.wheel(0, 2500);
  await expect(pageInput(right)).not.toHaveValue("1");
  await expect(pageInput(left)).toHaveValue("1");
  await expect(left.getByRole("region", { name: "Page 1", exact: true })).toBeInViewport();

  // The pane labels stay visible while the current pane scrolls.
  await expect(page.getByText(/^Current version · 4 · .+ · Anna Berg$/)).toBeInViewport();

  // Narrower than 1024 px falls back to the Open view; back to current restores the sidebars.
  await page.setViewportSize({ width: 900, height: 720 });
  await expect(panes).toHaveCount(1);
  await expect(page.getByText(VERSION_3_BAR)).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole("button", { name: "Back to current" }).click();
  await expect(viewer.rightSidebar).toHaveAccessibleName("Versions");
  await expect(viewer.leftSidebar.getByRole("tabpanel")).toBeVisible();
});

test("sync scrolling moves the other pane to the same page without ping-pong (spec-sync-scroll SS2b)", async ({
  viewer,
  page,
}) => {
  // Three pages on both sides, so a wheel scroll changes the page.
  await installFakeVersioningHost(page, { versionPdf: readFileSync(files.text), entries: ENTRIES });
  await viewer.goto();
  await viewer.openDocument(files.text, 3);
  await viewer.openRightTab("Versions");
  await viewer.rightSidebar
    .getByRole("tabpanel")
    .getByRole("listitem")
    .filter({ hasText: /\bVersion 3\b/ })
    .last()
    .getByRole("button", { name: "Compare", exact: true })
    .click();
  const panes = page.getByRole("main");
  await expect(panes).toHaveCount(2);
  const [left, right] = [panes.nth(0), panes.nth(1)];
  const pageInput = (pane: typeof left) =>
    pane.getByRole("group", { name: "Page", exact: true }).getByRole("textbox");

  const sync = page.getByRole("button", { name: "Sync scrolling", exact: true });
  await expect(sync).toHaveAttribute("aria-pressed", "false");
  await sync.click();
  await expect(sync).toHaveAttribute("aria-pressed", "true");

  await left.hover();
  // The wheel scroll is animated and can rest on page 2 for a while; 2500 px is past the end of the
  // three pages, so wait for the settled last page before checking the other pane. On a slow runner
  // WebKit sometimes stayed on page 2 for the whole timeout, so the wheel is repeated until it lands.
  const leftPage = "3";
  await expect(async () => {
    await page.mouse.wheel(0, 2500);
    await expect(pageInput(left)).toHaveValue(leftPage, { timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await expect(pageInput(right)).toHaveValue(leftPage);

  // Both page inputs stay stable for ~300 ms: no feedback loop between the panes.
  const seen = new Set<string>();
  for (const end = Date.now() + 300; Date.now() < end;)
    seen.add(`${await pageInput(left).inputValue()}|${await pageInput(right).inputValue()}`);
  expect([...seen]).toEqual([`${leftPage}|${leftPage}`]);

  // Off again: scrolling the left pane leaves the right pane where it is.
  await sync.click();
  await expect(sync).toHaveAttribute("aria-pressed", "false");
  await left.hover();
  await page.mouse.wheel(0, -2500);
  await expect(pageInput(left)).toHaveValue("1");
  await expect(pageInput(right)).toHaveValue(leftPage);
});
