import { test as base } from "@playwright/test";
import { ViewerPage } from "./pages/ViewerPage";

/** One recorded call of `print()` in a print iframe. */
export interface PrintCall {
  /** Number of `<img>` pages in the print document when print() was called. */
  images: number;
  /** All images had finished loading. */
  imagesLoaded: boolean;
  /** Text of the print document's body (used for DOCX printing, which prints HTML). */
  textLength: number;
  /** The `size` of the print document's `@page` rule, e.g. "landscape". */
  pageSize: string | null;
  /** Inline width of the first page image (set for "actual size" printing). */
  firstImageWidth: string;
}

declare global {
  interface Window {
    __printCalls?: PrintCall[];
  }
}

/**
 * Replaces `print()` of every iframe window with a recorder, so tests can assert that printing
 * was started without opening the browser's (blocking) print dialog. The viewer prints through
 * a hidden iframe it creates and fills with `document.write`.
 */
function stubIframePrint(): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow");
  const getter = descriptor?.get;
  if (!getter) return;
  window.__printCalls = [];
  Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
    configurable: true,
    get(this: HTMLIFrameElement) {
      const win = getter.call(this) as Window | null;
      if (win) {
        try {
          win.print = () => {
            const images = Array.from(win.document.images);
            window.__printCalls?.push({
              images: images.length,
              imagesLoaded: images.every((img) => img.complete && img.naturalWidth > 0),
              textLength: win.document.body?.innerText.length ?? 0,
              pageSize:
                /@page\s*{[^}]*size:\s*([\w-]+)/.exec(win.document.head?.textContent ?? "")?.[1] ??
                null,
              firstImageWidth: images[0]?.style.width ?? "",
            });
          };
        } catch {
          // Cross-origin frames cannot be patched; the viewer never prints through those.
        }
      }
      return win;
    },
  });
}

export const test = base.extend<{ viewer: ViewerPage; stubPrint: void }>({
  // Depends on stubPrint so the stub is installed before the app loads.
  viewer: async ({ page, stubPrint: _stubPrint }, use) => {
    const viewer = new ViewerPage(page);
    await viewer.goto();
    await use(viewer);
  },
  stubPrint: [
    async ({ page }, use) => {
      await page.addInitScript(stubIframePrint);
      await use();
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
