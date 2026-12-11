import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { libAssets } from "./scripts/libAssets";
import { pdfjsAssets } from "./scripts/pdfjsAssets";

// `vite build` builds the demo app; `vite build --mode lib` builds the npm package and
// `vite build --mode node` adds its Node.js entry.
export default defineConfig(({ mode }) => ({
  plugins:
    mode === "node" ? [] : [react(), pdfjsAssets(), ...(mode === "lib" ? [libAssets()] : [])],
  base: "./",
  worker: { format: "es" },
  // Pre-bundled so the lazy DOCX/PPTX imports never hit a mid-session dependency re-optimization.
  optimizeDeps: { include: ["docx-preview", "@aiden0z/pptx-renderer"] },
  build:
    mode === "lib"
      ? {
          outDir: "dist/lib",
          sourcemap: true,
          lib: {
            entry: resolve(import.meta.dirname, "src/index.ts"),
            formats: ["es"],
            fileName: "ninoxdocumentviewer",
          },
          rollupOptions: {
            external: ["react", "react-dom", "react-dom/client", "react/jsx-runtime"],
            output: {
              assetFileNames: (info) =>
                info.names.some((n) => n.endsWith(".css"))
                  ? "ninoxdocumentviewer.css"
                  : "assets/[name]-[hash][extname]",
            },
          },
        }
      : mode === "node"
        ? {
            // The Node.js entry, added to the lib build: pdf.js and the canvas stay imports, so
            // Node loads them, with their worker and native binary, from node_modules.
            outDir: "dist/lib",
            emptyOutDir: false,
            sourcemap: true,
            target: "node22",
            lib: {
              entry: resolve(import.meta.dirname, "src/thumbnail.ts"),
              formats: ["es"],
              fileName: "thumbnail",
            },
            rollupOptions: { external: [/^node:/, /^pdfjs-dist\//, "@napi-rs/canvas", "utif2"] },
          }
        : { outDir: "dist/app", sourcemap: true },
  publicDir: mode === "lib" || mode === "node" ? false : "public",
}));
