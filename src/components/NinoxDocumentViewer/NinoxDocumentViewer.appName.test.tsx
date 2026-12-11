/** `appName` replaces the product name above the file name in the title bar. */
import { describe, expect, it } from "vitest";
import { flush, renderViewer } from "../../test/renderViewer";

const appNameText = () => document.querySelector(".ndv-app-name")?.textContent;

describe("appName prop", { timeout: 30000 }, () => {
  it("defaults to the translated product name", async () => {
    await renderViewer({ titleBar: true });
    await flush();

    expect(appNameText()).toBe("NinoxDocumentViewer");
  });

  it("replaces the product name", async () => {
    await renderViewer({ titleBar: true, appName: "Ninox document viewer" });
    await flush();

    expect(appNameText()).toBe("Ninox document viewer");
  });
});
