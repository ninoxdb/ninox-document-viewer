import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Plugin } from "vite";

const require = createRequire(import.meta.url);
const root = dirname(require.resolve("pdfjs-dist/package.json"));
// CMaps for CJK text, standard font data for PDFs without embedded fonts,
// wasm decoders for JPEG 2000 / JBIG2 images, ICC profiles for colour conversion.
const folders = ["cmaps", "standard_fonts", "wasm", "iccs"];

/**
 * Serves pdf.js runtime assets under `/pdfjs/` in dev and copies them into the build.
 *
 * @returns The Vite plugin.
 */
export function pdfjsAssets(): Plugin {
  return {
    name: "nxdv-pdfjs-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const match = /\/pdfjs\/([a-z_]+)\/([^/?#]+)/.exec(req.url ?? "");
        if (!match || !folders.includes(match[1])) return next();
        try {
          res.end(readFileSync(join(root, match[1], decodeURIComponent(match[2]))));
        } catch {
          res.statusCode = 404;
          res.end();
        }
      });
    },
    generateBundle() {
      for (const folder of folders) {
        for (const file of readdirSync(join(root, folder))) {
          this.emitFile({
            type: "asset",
            fileName: `pdfjs/${folder}/${file}`,
            source: readFileSync(join(root, folder, file)),
          });
        }
      }
    },
  };
}
