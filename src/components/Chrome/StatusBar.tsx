import { ChevronDown, ChevronUp, ChevronsDown, ChevronsUp, Minus, Plus } from "lucide-react";
import { useState } from "react";
import { useViewer, useViewerState } from "../context";
import { IconButton } from "../ui/ui";

const PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

/** Props of {@link StatusBar}. */
export interface StatusBarProps {
  /** Pages to navigate; 0 for content without pages (text), which gets only zoom controls. */
  pageCount: number;
}

/** Page navigation and zoom controls under the document. */
export function StatusBar({ pageCount }: StatusBarProps) {
  const { controller, t } = useViewer();
  const current = useViewerState((s) => s.currentPage);
  const zoom = useViewerState((s) => s.zoom);
  const zoomMode = useViewerState((s) => s.settings.zoomMode);
  // null shows the current page; a string is what the user is typing.
  const [pageInput, setPageInput] = useState<string | null>(null);

  // Fitting needs page sizes, so content without pages only offers fixed levels.
  const paged = pageCount > 0;
  const zoomValue = paged ? zoomMode : "custom";

  return (
    <div className="nxdv-statusbar">
      {paged && (
        <div className="nxdv-statusbar-group" role="group" aria-label={t("page")}>
          <IconButton
            className="nxdv-hide-mobile"
            label={t("firstPage")}
            icon={<ChevronsUp size={18} />}
            disabled={current === 0}
            onClick={() => controller.goToPage(0)}
          />
          <IconButton
            label={t("previousPage")}
            icon={<ChevronUp size={18} />}
            disabled={current === 0}
            onClick={() => controller.goToPage(current - 1)}
          />
          <form
            className="nxdv-page-input"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(pageInput);
              if (Number.isInteger(n)) controller.goToPage(n - 1);
              setPageInput(null);
            }}
          >
            <input
              aria-label={t("page")}
              data-tooltip={t("page")}
              inputMode="numeric"
              value={pageInput ?? String(current + 1)}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => setPageInput(null)}
            />
            <span>/ {pageCount}</span>
          </form>
          <IconButton
            label={t("nextPage")}
            icon={<ChevronDown size={18} />}
            disabled={current >= pageCount - 1}
            onClick={() => controller.goToPage(current + 1)}
          />
          <IconButton
            className="nxdv-hide-mobile"
            label={t("lastPage")}
            icon={<ChevronsDown size={18} />}
            disabled={current >= pageCount - 1}
            onClick={() => controller.goToPage(pageCount - 1)}
          />
        </div>
      )}
      <div className="nxdv-statusbar-group" role="group" aria-label={t("zoom")}>
        <IconButton
          label={t("zoomOut")}
          shortcut="Ctrl+-"
          icon={<Minus size={18} />}
          onClick={() => controller.zoomOut()}
        />
        <select
          className="nxdv-zoom-select"
          aria-label={t("zoom")}
          data-tooltip={t("zoom")}
          value={zoomValue}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "fit-width" || v === "fit-page" || v === "auto") controller.applyZoomMode(v);
            else if (v !== "custom") controller.zoomTo(Number(v));
          }}
        >
          <option value="custom">{Math.round(zoom * 100)} %</option>
          {paged && (
            <>
              <option value="auto">
                {zoomMode === "auto" ? `${Math.round(zoom * 100)} % · ${t("auto")}` : t("auto")}
              </option>
              <option value="fit-width">
                {zoomMode === "fit-width"
                  ? `${Math.round(zoom * 100)} % · ${t("fitWidth")}`
                  : t("fitWidth")}
              </option>
              <option value="fit-page">
                {zoomMode === "fit-page"
                  ? `${Math.round(zoom * 100)} % · ${t("fitPage")}`
                  : t("fitPage")}
              </option>
            </>
          )}
          {PRESETS.map((p) => (
            <option key={p} value={p}>
              {p * 100} %
            </option>
          ))}
        </select>
        <IconButton
          label={t("zoomIn")}
          shortcut="Ctrl++"
          icon={<Plus size={18} />}
          onClick={() => controller.zoomIn()}
        />
      </div>
    </div>
  );
}
