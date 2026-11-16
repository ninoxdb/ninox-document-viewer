import { files } from "./support/files";
import { fullscreenChanges, viewerUrl } from "./support/host";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

/**
 * Headless browsers may grant or refuse browser full screen; either way the viewer must switch
 * its own full-screen state, mark the root and tell the host.
 */
async function expectToggleRoundTrip(viewer: ViewerPage) {
  const root = viewer.page.locator("[data-fullscreen]");
  await expect(root).toHaveCount(0);

  await viewer.fullscreenToggle.click();
  await expect(root).toHaveCount(1);
  await expect.poll(() => viewer.isFullscreenOn()).toBe(true);
  await expect.poll(async () => (await fullscreenChanges(viewer.page)).at(-1)).toBe(true);

  await viewer.fullscreenToggle.click();
  await expect(root).toHaveCount(0);
  await expect.poll(() => viewer.isFullscreenOn()).toBe(false);
  await expect.poll(async () => (await fullscreenChanges(viewer.page)).at(-1)).toBe(false);
  await expect(viewer.pageRegion(1)).toBeVisible();
}

test.describe("full screen", () => {
  test("switches full screen on and off from the top bar", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await expect(viewer.topBar.getByRole("button", { name: "Full screen" })).toBeVisible();

    await expectToggleRoundTrip(viewer);
  });

  test("switches full screen on and off without the title bar", async ({ viewer }) => {
    await viewer.goto(viewerUrl({ titleBar: false }));
    await viewer.chooseFiles(() => viewer.chooseFromMainMenu("Open file"), files.text);
    await expect(viewer.pageRegion(1)).toBeVisible();

    await expectToggleRoundTrip(viewer);
  });
});
