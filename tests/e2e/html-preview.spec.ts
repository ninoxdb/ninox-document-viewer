/**
 * spec html-live-preview AC5: the HTML preview runs no script, loads nothing and navigates
 * nowhere, in a real browser. Every URL in the fixture points at the canary host; every request
 * to it is recorded (and aborted) and counted at the very end.
 */
import { BENIGN_TEXT, CANARY_HOST, HOSTILE_HTML, SCRIPT_MARKER } from "../fixtures/text/factories";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { expect, test } from "./fixtures";

const PREVIEW = '[data-testid="html-preview"]';

test.describe("HTML preview", () => {
  test("shows the page without running script, loading resources or navigating", async ({
    viewer,
    page,
    context,
  }) => {
    const canaryRequests: string[] = [];
    // On the context, so requests of popups and of every frame are seen too.
    await context.route(
      (url) => url.hostname === CANARY_HOST,
      (route) => {
        canaryRequests.push(route.request().url());
        return route.abort("blockedbyclient");
      },
    );
    const hostUrl = page.url();

    await viewer.open({
      name: "hostile.html",
      mimeType: "text/html",
      buffer: Buffer.from(HOSTILE_HTML),
    });
    // An HTML file opens in Source; the preview is an explicit click (ADR 0017).
    await expect(page.locator(PREVIEW)).toHaveCount(0);
    await page.getByRole("radio", { name: "Preview" }).click();
    const frame = page.frameLocator(PREVIEW);
    await expect(frame.getByText(BENIGN_TEXT)).toBeVisible();

    await frame.getByText("Plain link").click();
    await frame.getByText("SMIL link").click();
    await frame.getByRole("button", { name: "Submit form" }).click();
    // A last round trip through the frame, so anything the clicks started has been issued.
    await expect(frame.getByText(BENIGN_TEXT)).toBeVisible();

    await expect(frame.getByText(SCRIPT_MARKER)).toHaveCount(0);
    // The sandboxed frame has an opaque origin, so its URL comes from Playwright, not the page.
    const previewFrame = await (await page.locator(PREVIEW).elementHandle())?.contentFrame();
    expect(previewFrame?.url()).toBe("about:srcdoc");
    expect(page.url()).toBe(hostUrl);
    expect(context.pages()).toHaveLength(1);
    await expectNoSeriousA11yViolations(page, { exclude: PREVIEW });
    expect(canaryRequests).toEqual([]);
  });
});
