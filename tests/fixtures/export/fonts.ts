import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fontFileFor } from "../../../src/lib/export/fontFiles";
import type { FontProvider } from "../../../src/lib/export/types";

const require = createRequire(import.meta.url);

/**
 * Font provider for Node tests and scripts: reads the bundled Noto WOFF files from node_modules.
 *
 * @returns A provider that caches each file after the first read.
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
        cache.set(path, pending);
      }
      return pending;
    },
  };
}
