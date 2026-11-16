import { fontFileFor } from "./fontFiles";
import { ExportError, type FontProvider } from "./types";

type UrlModule = { default: string };

// Dynamic `?url` imports: in the app build Vite emits each font as an asset and the chunk only
// holds its URL; in the library build the font is inlined into its own chunk. Either way a font is
// only downloaded when an export draws text in that style.
const URLS: Record<string, () => Promise<UrlModule>> = {
  "noto-sans-latin-400-normal.woff": () =>
    import("@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?url"),
  "noto-sans-latin-400-italic.woff": () =>
    import("@fontsource/noto-sans/files/noto-sans-latin-400-italic.woff?url"),
  "noto-sans-latin-700-normal.woff": () =>
    import("@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff?url"),
  "noto-sans-latin-700-italic.woff": () =>
    import("@fontsource/noto-sans/files/noto-sans-latin-700-italic.woff?url"),
  "noto-sans-latin-ext-400-normal.woff": () =>
    import("@fontsource/noto-sans/files/noto-sans-latin-ext-400-normal.woff?url"),
  "noto-sans-latin-ext-400-italic.woff": () =>
    import("@fontsource/noto-sans/files/noto-sans-latin-ext-400-italic.woff?url"),
  "noto-sans-latin-ext-700-normal.woff": () =>
    import("@fontsource/noto-sans/files/noto-sans-latin-ext-700-normal.woff?url"),
  "noto-sans-latin-ext-700-italic.woff": () =>
    import("@fontsource/noto-sans/files/noto-sans-latin-ext-700-italic.woff?url"),
  "noto-sans-cyrillic-400-normal.woff": () =>
    import("@fontsource/noto-sans/files/noto-sans-cyrillic-400-normal.woff?url"),
  "noto-sans-cyrillic-400-italic.woff": () =>
    import("@fontsource/noto-sans/files/noto-sans-cyrillic-400-italic.woff?url"),
  "noto-sans-cyrillic-700-normal.woff": () =>
    import("@fontsource/noto-sans/files/noto-sans-cyrillic-700-normal.woff?url"),
  "noto-sans-cyrillic-700-italic.woff": () =>
    import("@fontsource/noto-sans/files/noto-sans-cyrillic-700-italic.woff?url"),
  "noto-serif-latin-400-normal.woff": () =>
    import("@fontsource/noto-serif/files/noto-serif-latin-400-normal.woff?url"),
  "noto-serif-latin-400-italic.woff": () =>
    import("@fontsource/noto-serif/files/noto-serif-latin-400-italic.woff?url"),
  "noto-serif-latin-700-normal.woff": () =>
    import("@fontsource/noto-serif/files/noto-serif-latin-700-normal.woff?url"),
  "noto-serif-latin-700-italic.woff": () =>
    import("@fontsource/noto-serif/files/noto-serif-latin-700-italic.woff?url"),
  "noto-serif-latin-ext-400-normal.woff": () =>
    import("@fontsource/noto-serif/files/noto-serif-latin-ext-400-normal.woff?url"),
  "noto-serif-latin-ext-400-italic.woff": () =>
    import("@fontsource/noto-serif/files/noto-serif-latin-ext-400-italic.woff?url"),
  "noto-serif-latin-ext-700-normal.woff": () =>
    import("@fontsource/noto-serif/files/noto-serif-latin-ext-700-normal.woff?url"),
  "noto-serif-latin-ext-700-italic.woff": () =>
    import("@fontsource/noto-serif/files/noto-serif-latin-ext-700-italic.woff?url"),
  "noto-serif-cyrillic-400-normal.woff": () =>
    import("@fontsource/noto-serif/files/noto-serif-cyrillic-400-normal.woff?url"),
  "noto-serif-cyrillic-400-italic.woff": () =>
    import("@fontsource/noto-serif/files/noto-serif-cyrillic-400-italic.woff?url"),
  "noto-serif-cyrillic-700-normal.woff": () =>
    import("@fontsource/noto-serif/files/noto-serif-cyrillic-700-normal.woff?url"),
  "noto-serif-cyrillic-700-italic.woff": () =>
    import("@fontsource/noto-serif/files/noto-serif-cyrillic-700-italic.woff?url"),
  "noto-sans-mono-latin-400-normal.woff": () =>
    import("@fontsource/noto-sans-mono/files/noto-sans-mono-latin-400-normal.woff?url"),
  "noto-sans-mono-latin-700-normal.woff": () =>
    import("@fontsource/noto-sans-mono/files/noto-sans-mono-latin-700-normal.woff?url"),
  "noto-sans-mono-latin-ext-400-normal.woff": () =>
    import("@fontsource/noto-sans-mono/files/noto-sans-mono-latin-ext-400-normal.woff?url"),
  "noto-sans-mono-latin-ext-700-normal.woff": () =>
    import("@fontsource/noto-sans-mono/files/noto-sans-mono-latin-ext-700-normal.woff?url"),
  "noto-sans-mono-cyrillic-400-normal.woff": () =>
    import("@fontsource/noto-sans-mono/files/noto-sans-mono-cyrillic-400-normal.woff?url"),
  "noto-sans-mono-cyrillic-700-normal.woff": () =>
    import("@fontsource/noto-sans-mono/files/noto-sans-mono-cyrillic-700-normal.woff?url"),
};

const cache = new Map<string, Promise<Uint8Array>>();

async function fetchFont(fileName: string): Promise<Uint8Array> {
  const { default: url } = await URLS[fileName]();
  const response = await fetch(url);
  if (!response.ok) {
    throw new ExportError(
      "FONT_LOAD",
      `Loading font ${fileName} failed with HTTP ${response.status}.`,
    );
  }
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * Font provider for the browser build. Loads the bundled Noto WOFF files on first use and keeps
 * them in memory for later exports.
 *
 * @example
 * const { bytes } = await buildPdf(model, sources, options, browserFontProvider);
 */
export const browserFontProvider: FontProvider = {
  load(family, bold, italic, subset) {
    const { fileName } = fontFileFor(family, bold, italic, subset);
    let pending = cache.get(fileName);
    if (!pending) {
      pending = fetchFont(fileName);
      // A failed download must not poison the cache for the next attempt.
      pending.catch(() => cache.delete(fileName));
      cache.set(fileName, pending);
    }
    return pending;
  },
};
