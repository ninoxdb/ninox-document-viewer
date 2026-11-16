import { useCallback } from "react";
import { useViewer } from "../context";
import { OfficeView, type OfficePage, type OfficeRenderResult } from "../OfficeView/OfficeView";

/** Gap between slides (matches the CSS margin), in CSS pixels at zoom 1. */
const SLIDE_GUTTER = 24;

// One slide per sheet at the slide's own size, so printing to PDF keeps the aspect ratio.
const slidePrintCss = (pages: OfficePage[]) =>
  pages.length > 0
    ? `@page{size:${pages[0].widthPt}pt ${pages[0].heightPt}pt}section{overflow:hidden}`
    : "";

/** Read-only PowerPoint presentation view with PDF export and "annotate as PDF". */
export function PptxView() {
  const { t } = useViewer();

  const render = useCallback(
    async (bytes: Uint8Array, container: HTMLElement): Promise<OfficeRenderResult> => {
      const { renderPptx } = await import("../../lib/pptx");
      const result = await renderPptx(bytes, container);
      // The renderer drops the pictures' descriptions; give them at least a generic alt text.
      for (const img of container.querySelectorAll("img:not([alt])"))
        img.setAttribute("alt", t("image"));
      return result;
    },
    [t],
  );

  const progressLabel = useCallback(
    (done: number, total: number) => t("convertingSlides", { done, total }),
    [t],
  );

  return (
    <OfficeView
      badge={t("pptxReadOnly")}
      render={render}
      pageGutter={SLIDE_GUTTER}
      progressLabel={progressLabel}
      printCss={slidePrintCss}
      containerClassName="nxdv-docx-container nxdv-pptx-container"
    />
  );
}
