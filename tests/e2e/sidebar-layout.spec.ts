/**
 * Viewer UI round (spec-ui-round) U1 and U2 end to end: the right sidebar's icon tabs fit at the
 * sidebar's minimum width, and both sidebars resize by pointer drag and keep their width after a
 * reload (settings in IndexedDB).
 */
import { readFileSync } from "node:fs";
import { files } from "./support/files";
import { installFakeVersioningHost } from "./support/host";
import { expect, test } from "./fixtures";

test.beforeEach(async ({ page }) => {
  // All four right tabs (incl. Versions) only exist with a versioning host.
  await installFakeVersioningHost(page, {
    versionPdf: readFileSync(files.text),
    entries: [{ n: 1, current: true, byName: "Anna Berg", at: Date.UTC(2026, 0, 2) }],
  });
});

test("right sidebar tabs fit without horizontal scrolling at the minimum width", async ({
  viewer,
}) => {
  await viewer.goto();
  await viewer.openDocument(files.text, 3);
  await viewer.openRightTab("Properties");

  const handle = viewer.resizeHandle("right");
  await expect(handle).toBeVisible();
  await handle.focus();
  await handle.press("Home");
  await expect(handle).toHaveAttribute("aria-valuenow", "240");

  const tablist = viewer.rightSidebar.getByRole("tablist");
  await expect(tablist.getByRole("tab")).toHaveCount(4);
  const overflow = await viewer.rightSidebar.evaluate((el) => {
    const nodes = [el, ...el.querySelectorAll<HTMLElement>("*")];
    return nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).length;
  });
  expect(overflow).toBe(0);
  for (const name of ["Properties", "Comments", "Form", "Versions"])
    await expect(tablist.getByRole("tab", { name, exact: true })).toBeInViewport({ ratio: 1 });
});

test("dragging the left handle resizes the pages panel and the width survives a reload", async ({
  viewer,
  page,
}) => {
  await viewer.goto();
  await viewer.openDocument(files.text, 3);
  await viewer.openLeftTab("Pages");
  const before = (await viewer.leftPanel.boundingBox())!.width;
  await expect(viewer.resizeHandle("left")).toBeVisible();

  const box = (await viewer.resizeHandle("left").boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 50, y, { steps: 5 });
  await page.mouse.move(box.x + box.width / 2 + 100, y, { steps: 5 });
  await page.mouse.up();

  await expect
    .poll(async () => (await viewer.leftPanel.boundingBox())!.width)
    .toBeCloseTo(before + 100, -1);
  const resized = Number(await viewer.resizeHandle("left").getAttribute("aria-valuenow"));
  expect(resized).toBeGreaterThan(before + 80);

  await page.reload();
  await expect(viewer.emptyStateHeading).toBeVisible();
  await viewer.openDocument(files.text, 3);
  await viewer.openLeftTab("Pages");

  await expect(viewer.resizeHandle("left")).toHaveAttribute("aria-valuenow", String(resized));
  expect((await viewer.leftPanel.boundingBox())!.width).toBeCloseTo(resized, -1);
});

test("dragging the right handle to the left widens the right sidebar", async ({ viewer, page }) => {
  await viewer.goto();
  await viewer.openDocument(files.text, 3);
  await viewer.openRightTab("Properties");
  const before = (await viewer.rightSidebar.boundingBox())!.width;
  await expect(viewer.resizeHandle("right")).toBeVisible();

  const box = (await viewer.resizeHandle("right").boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 40, y, { steps: 5 });
  await page.mouse.up();

  await expect
    .poll(async () => (await viewer.rightSidebar.boundingBox())!.width)
    .toBeCloseTo(before + 40, -1);
});
