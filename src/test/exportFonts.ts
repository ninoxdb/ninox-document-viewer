/**
 * Lets component tests run PDF exports in jsdom. The browser font provider fetches the bundled
 * Noto files by URL (`/@fs/<absolute path>` or `/node_modules/...` under Vitest) and inflates WOFF tables through
 * `Blob.stream()`, which jsdom's Blob lacks. Both are stubbed at the system boundary: `fetch`
 * reads the font file from disk, and `Blob.prototype.stream` is added when missing.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { vi } from "vitest";

/**
 * Installs the font `fetch` stub and the `Blob.stream` polyfill; call in `beforeEach`.
 *
 * @returns Restores the previous `fetch` (other global stubs of the viewer env stay).
 */
export function installExportFonts(): () => void {
  const previous = globalThis.fetch;
  if (typeof Blob.prototype.stream !== "function") {
    Object.defineProperty(Blob.prototype, "stream", {
      configurable: true,
      value(this: Blob) {
        const bytes = this.arrayBuffer();
        return new ReadableStream<Uint8Array>({
          async start(controller) {
            controller.enqueue(new Uint8Array(await bytes));
            controller.close();
          },
        });
      },
    });
  }
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!/\.woff2?(\?|$)/.test(url)) return previous(input);
    const raw = decodeURIComponent(url.replace(/^\/@fs/, "").split("?")[0]);
    // Vite serves files inside the project root as `/node_modules/...`, others as `/@fs/<absolute path>`.
    const path = raw.startsWith("/node_modules/") ? join(process.cwd(), raw) : raw;
    return new Response(new Uint8Array(await readFile(path)));
  }) as typeof fetch;
  return () => {
    globalThis.fetch = previous;
  };
}
