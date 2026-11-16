import type { TextLayer } from "pdfjs-dist/legacy/build/pdf.mjs";

/** Rendered pdf.js text layers by container, so search highlighting can find their spans. */
export const textLayers = new WeakMap<HTMLElement, TextLayer>();
