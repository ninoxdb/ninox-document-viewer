/**
 * Spec LC (live-check batch 1) end to end: LC4 both compare panes lay out the same document
 * identically, LC5 the pressed state of the VersionBar toggles is visible in both designs and
 * both themes. The host is the fake from `support/host.ts`.
 */
import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { files } from "./support/files";
import { installFakeVersioningHost, type FakeVersionEntry } from "./support/host";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

const T0 = Date.UTC(2026, 0, 2, 9, 0, 0);

const ENTRIES: FakeVersionEntry[] = [
  { n: 4, current: true, byName: "Anna Berg", at: T0 + 1000 },
  { n: 3, current: false, byName: "Ben Kurz", at: T0 },
];

/** Opens `files.text` as the current document and compares it with version 3 (the same bytes). */
async function enterCompare(
  viewer: ViewerPage,
  page: Page,
  look?: { design: string; theme: string },
): Promise<[Locator, Locator]> {
  await installFakeVersioningHost(page, { versionPdf: readFileSync(files.text), entries: ENTRIES });
  await viewer.goto();
  await page.setViewportSize({ width: 1280, height: 720 });
  if (look) {
    await viewer.topBarButton("Settings").click();
    const dialog = viewer.dialog("Settings");
    await dialog.getByRole("radio", { name: look.design }).click();
    await dialog.getByRole("radio", { name: look.theme }).click();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toBeHidden();
  }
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
  return [panes.nth(0), panes.nth(1)];
}

/** Page 1 of a pane: its size and its offset from the pane's top-left corner. */
async function firstPageGeometry(pane: Locator) {
  const firstPage = pane.getByRole("region", { name: "Page 1", exact: true });
  await expect(firstPage).toBeVisible();
  const p = (await firstPage.boundingBox())!;
  const box = (await pane.boundingBox())!;
  return { width: p.width, height: p.height, x: p.x - box.x, y: p.y - box.y };
}

test("LC4: compare panes show page 1 of the same document at the same size and offset", async ({
  viewer,
  page,
}) => {
  const [left, right] = await enterCompare(viewer, page);

  // Both panes fit the page after load; wait until the geometry has settled on both sides.
  await expect
    .poll(async () => {
      const [a, b] = [await firstPageGeometry(left), await firstPageGeometry(right)];
      return Math.max(
        Math.abs(a.width - b.width),
        Math.abs(a.height - b.height),
        Math.abs(a.x - b.x),
        Math.abs(a.y - b.y),
      );
    })
    .toBeLessThanOrEqual(1);
});

const DESIGNS = ["Classic", "Modern"] as const;
const THEMES = ["Light", "Dark"] as const;

for (const design of DESIGNS) {
  for (const theme of THEMES) {
    test(`LC5: Sync scrolling looks pressed when on (${design}, ${theme.toLowerCase()})`, async ({
      viewer,
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme === "Dark" ? "dark" : "light" });
      await enterCompare(viewer, page, { design, theme });

      const sync = page.getByRole("button", { name: "Sync scrolling", exact: true });
      const look = () =>
        sync.evaluate((el) => {
          const s = getComputedStyle(el);
          return { background: s.backgroundColor, border: s.borderColor };
        });
      // Away from the button, so hover styles do not count as "pressed".
      await page.mouse.move(0, 0);
      await expect(sync).toHaveAttribute("aria-pressed", "false");
      const off = await look();

      await sync.click();
      await page.mouse.move(0, 0);
      await expect(sync).toHaveAttribute("aria-pressed", "true");
      await expect.poll(look).not.toEqual(off);
    });
  }
}
