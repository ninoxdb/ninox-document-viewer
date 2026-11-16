import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { Plugin } from "vite";

/**
 * Library mode inlines every `?url` import as base64, which would put the
 * pdf.js worker (~1 MB) and all export fonts into the main bundle. This plugin
 * emits them as separate files next to the bundle instead and resolves their
 * URL relative to the importing module at runtime.
 *
 * @returns The Vite plugin; use it only for `--mode lib`.
 */
export function libAssets(): Plugin {
  return {
    name: "nxdv-lib-assets",
    enforce: "pre",
    async resolveId(source, importer) {
      if (!source.endsWith("?url")) return null;
      const resolved = await this.resolve(source.slice(0, -4), importer, { skipSelf: true });
      return resolved ? `\0nxdv-url:${resolved.id}` : null;
    },
    load(id) {
      if (!id.startsWith("\0nxdv-url:")) return null;
      const file = id.slice("\0nxdv-url:".length);
      const ref = this.emitFile({
        type: "asset",
        name: basename(file),
        source: readFileSync(file),
      });
      return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
    },
  };
}
