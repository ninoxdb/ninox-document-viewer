import { useCallback } from "react";
import { useViewer } from "../context";
import { OfficeView, type OfficePage, type OfficeRenderResult } from "../OfficeView/OfficeView";

/** docx-preview's padding around and gap between pages, in CSS pixels at zoom 1. */
const PAGE_GUTTER = 30;

const noPrintCss = (_pages: OfficePage[]) => "";

/** Read-only Word document view with PDF export and "annotate as PDF". */
export function DocxView() {
  const { t } = useViewer();

  const render = useCallback(
    async (bytes: Uint8Array, container: HTMLElement): Promise<OfficeRenderResult> => {
      const { renderDocx } = await import("../../lib/docx");
      const result = await renderDocx(bytes, container);
      // docx-preview renders pictures without alt text; give them at least a generic one.
      for (const img of container.querySelectorAll("img:not([alt])"))
        img.setAttribute("alt", t("image"));
      return result;
    },
    [t],
  );

  const progressLabel = useCallback(
    (done: number, total: number) => t("convertingDocx", { done, total }),
    [t],
  );

  return (
    <OfficeView
      badge={t("docxReadOnly")}
      render={render}
      pageGutter={PAGE_GUTTER}
      progressLabel={progressLabel}
      printCss={noPrintCss}
      containerClassName="nxdv-docx-container"
    />
  );
}
