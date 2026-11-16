import { useCallback } from "react";
import { useViewer } from "../context";
import { OfficeView, type OfficePage, type OfficeRenderResult } from "../OfficeView/OfficeView";

/** Gap between pages (matches the CSS margin), in CSS pixels at zoom 1. */
const PAGE_GUTTER = 24;

// Sheets can mix paper sizes and orientations, so each size gets a named page.
const sheetPrintCss = (pages: OfficePage[]) => {
  const sizes = new Map<string, OfficePage>();
  for (const page of pages) {
    sizes.set(`${Math.round(page.widthPt)}x${Math.round(page.heightPt)}`, page);
  }
  return [...sizes]
    .map(
      ([key, page]) =>
        `@page p${key}{size:${page.widthPt}pt ${page.heightPt}pt}section[data-paper="${key}"]{page:p${key}}`,
    )
    .join("");
};

/** Read-only Excel workbook view with a worksheet picker, PDF export and "annotate as PDF". */
export function XlsxView() {
  const { t, locale } = useViewer();

  const render = useCallback(
    async (bytes: Uint8Array, container: HTMLElement): Promise<OfficeRenderResult> => {
      const { renderXlsx } = await import("../../lib/xlsx");
      // Numbers, dates and TRUE/FALSE follow the UI language, as Excel follows the system locale.
      const { pages, sheets } = await renderXlsx(bytes, container, { locale });
      return { pages, sections: sheets };
    },
    [locale],
  );

  const progressLabel = useCallback(
    (done: number, total: number) => t("convertingDocx", { done, total }),
    [t],
  );

  return (
    <OfficeView
      badge={t("xlsxReadOnly")}
      render={render}
      pageGutter={PAGE_GUTTER}
      progressLabel={progressLabel}
      printCss={sheetPrintCss}
      containerClassName="nxdv-docx-container nxdv-xlsx-container"
      sectionLabel={t("worksheet")}
    />
  );
}
