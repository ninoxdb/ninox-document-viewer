import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fontFileFor } from "./fontFiles";
import type { FontProvider } from "./types";

const require = createRequire(import.meta.url);

/**
 * Font provider for Node.js: reads the bundled Noto WOFF files of the installed `@fontsource`
 * packages (dependencies of this package), the same files the browser build loads.
 *
 * @returns A provider that caches each file after the first read.
 * @example
 * const { bytes } = await buildPdf(model, sources, options, nodeFontProvider());
 */
export function nodeFontProvider(): FontProvider {
  const cache = new Map<string, Promise<Uint8Array>>();
  return {
    load(family, bold, italic, subset) {
      const { packageName, fileName } = fontFileFor(family, bold, italic, subset);
      const packageDir = dirname(require.resolve(`${packageName}/package.json`));
      const path = join(packageDir, "files", fileName);
      let pending = cache.get(path);
      if (!pending) {
        pending = readFile(path).then((buffer) => new Uint8Array(buffer));
        // A failed read must not poison the cache for the next attempt.
        pending.catch(() => cache.delete(path));
        cache.set(path, pending);
      }
      return pending;
    },
  };
}
