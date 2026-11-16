import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { libAssets } from "./scripts/libAssets";
import { pdfjsAssets } from "./scripts/pdfjsAssets";

// `vite build` builds the demo app; `vite build --mode lib` builds the npm package.
export default defineConfig(({ mode }) => ({
  plugins: [react(), pdfjsAssets(), ...(mode === "lib" ? [libAssets()] : [])],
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
            fileName: "nxdocviewer",
          },
          rollupOptions: {
            external: ["react", "react-dom", "react-dom/client", "react/jsx-runtime"],
            output: {
              assetFileNames: (info) =>
                info.names.some((n) => n.endsWith(".css"))
                  ? "nxdocviewer.css"
                  : "assets/[name]-[hash][extname]",
            },
          },
        }
      : { outDir: "dist/app", sourcemap: true },
  publicDir: mode === "lib" ? false : "public",
}));
