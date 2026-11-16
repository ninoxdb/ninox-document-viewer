// Browser-only: reads canvas pixels. Covered by the Playwright PPTX print and export tests.

/**
 * Deep-clones an element and replaces each `<canvas>` in the clone with an `<img>` of its
 * current pixels, since cloning a canvas copies only the element, not what is drawn on it.
 * Slide charts are canvases; printing and PDF export both need them as images.
 *
 * @param element - Laid-out element to clone.
 * @returns The clone.
 * @throws {DOMException} `SecurityError` if a canvas is tainted by cross-origin content.
 */
export function cloneWithCanvasImages<T extends HTMLElement>(element: T): T {
  const clone = element.cloneNode(true) as T;
  const sources = element.querySelectorAll("canvas");
  clone.querySelectorAll("canvas").forEach((canvas, index) => {
    const source = sources[index];
    const image = element.ownerDocument.createElement("img");
    image.src = source.toDataURL("image/png");
    image.alt = "";
    image.style.cssText = canvas.style.cssText;
    image.style.width ||= `${source.clientWidth}px`;
    image.style.height ||= `${source.clientHeight}px`;
    canvas.replaceWith(image);
  });
  return clone;
}
