// Browser-only: inserts the pages into the DOM and waits for layout and fonts. Covered by the
// Playwright XLSX tests, not by unit coverage.
import { DOCX_STYLE_ATTRIBUTE } from "../docx/renderDocx";
import { XLSX_PAGE_CLASS } from "./html";
import { xlsxToHtml, type XlsxHtmlOptions } from "./xlsxToHtml";

/** One rendered page. */
export interface XlsxPage {
  /** The `<section>` holding the page, sized exactly to the paper. */
  element: HTMLElement;
  /** Paper width in points. */
  widthPt: number;
  /** Paper height in points. */
  heightPt: number;
}

/** Result of {@link renderXlsx}. */
export interface XlsxRenderResult {
  /** Rendered pages of all visible sheets in tab order. */
  pages: XlsxPage[];
  /** Each visible sheet with the index of its first page. */
  sheets: { name: string; firstPage: number }[];
}

/**
 * Renders an XLSX workbook into `container` as HTML, one `<section>` per printed page, entirely
 * in the browser.
 *
 * The container's previous content is replaced. Keep the container attached to the document,
 * because the pages must be laid out for PDF export. The page stylesheet goes into the container
 * and is tagged so the PDF rasteriser embeds it in its snapshots.
 *
 * @param bytes - The XLSX file contents.
 * @param container - Element to render into.
 * @param options - Locale and limits.
 * @returns The rendered pages with their sizes, and each sheet's first page.
 * @throws {XlsxRenderError} `encrypted-or-legacy`, `not-xlsx`, `too-large` or `corrupt`.
 * @example
 * ```ts
 * const { pages } = await renderXlsx(await file.arrayBuffer(), viewerElement, { locale: "en-US" });
 * const pdf = await docxPagesToPdf(pages.map((p) => p.element), { scale: 2, title: file.name });
 * ```
 */
export async function renderXlsx(
  bytes: ArrayBuffer | Uint8Array,
  container: HTMLElement,
  options: XlsxHtmlOptions,
): Promise<XlsxRenderResult> {
  const workbook = xlsxToHtml(bytes, options);
  const document = container.ownerDocument;
  const style = document.createElement("style");
  style.setAttribute(DOCX_STYLE_ATTRIBUTE, XLSX_PAGE_CLASS);
  style.textContent = workbook.css;
  container.replaceChildren(style);
  // Every value in the markup is escaped by buildWorkbookHtml.
  container.insertAdjacentHTML("beforeend", workbook.pages.map((page) => page.html).join(""));
  const sections = container.querySelectorAll<HTMLElement>(`:scope > section.${XLSX_PAGE_CLASS}`);
  const pages = Array.from(sections, (element, i) => ({
    element,
    widthPt: workbook.pages[i].widthPt,
    heightPt: workbook.pages[i].heightPt,
  }));
  // Web fonts used by the cells only start loading once layout runs.
  container.getBoundingClientRect();
  await document.fonts?.ready;
  return { pages, sheets: workbook.sheets };
}
