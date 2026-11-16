import { Loader2 } from "lucide-react";
import { useState } from "react";
import { PageRangeError, resolvePages } from "../../lib/pageRange";
import { selectDoc } from "../../state/store";
import { useViewer, useViewerState } from "../context";
import { Dialog, Segmented } from "../ui/ui";

/** Print options; pages are rendered with pdf.js and printed by the browser's print engine. */
export function PrintDialog() {
  const { store, controller, t } = useViewer();
  const open = useViewerState((s) => s.dialog === "print");
  const doc = useViewerState(selectDoc);
  const current = useViewerState((s) => s.currentPage);
  const [pages, setPages] = useState<"all" | "current" | "range">("all");
  const [range, setRange] = useState("");
  const [annotations, setAnnotations] = useState<"include" | "exclude">("include");
  const [orientation, setOrientation] = useState<"auto" | "portrait" | "landscape">("auto");
  const [scaling, setScaling] = useState<"fit" | "actual">("fit");
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!open || !doc) return null;
  const close = () => store.getState().openDialog(null);

  const run = async () => {
    setError(null);
    let pageIndices: number[];
    try {
      pageIndices = resolvePages(pages, range, current, doc.pages.length);
    } catch (e) {
      setError(e instanceof PageRangeError ? e.message : String(e));
      return;
    }
    setProgress(t("preparingPrint", { done: 0, total: pageIndices.length }));
    try {
      await controller.print({ pageIndices, annotations, orientation, scaling }, (done, total) =>
        setProgress(t("preparingPrint", { done, total })),
      );
      close();
    } catch (e) {
      setError(controller.describeError(e));
    } finally {
      setProgress(null);
    }
  };

  return (
    <Dialog
      title={t("printTitle")}
      open={open}
      onClose={close}
      footer={
        <>
          <button type="button" className="nxdv-button" onClick={close}>
            {t("cancel")}
          </button>
          <button
            type="button"
            className="nxdv-button nxdv-button-primary"
            disabled={progress !== null}
            onClick={() => void run()}
          >
            {progress ? <Loader2 size={16} className="nxdv-spin" /> : null} {progress ?? t("print")}
          </button>
        </>
      }
    >
      <div className="nxdv-form-grid">
        <fieldset className="nxdv-fieldset">
          <legend>{t("pageRange")}</legend>
          <Segmented
            label={t("pageRange")}
            value={pages}
            options={[
              { value: "all", label: t("allPages") },
              { value: "current", label: t("currentPage") },
              { value: "range", label: t("customRange") },
            ]}
            onChange={setPages}
          />
          {pages === "range" && (
            <input
              aria-label={t("customRange")}
              placeholder={t("rangePlaceholder")}
              value={range}
              onChange={(e) => setRange(e.target.value)}
            />
          )}
        </fieldset>
        <fieldset className="nxdv-fieldset">
          <legend>{t("annotationsOutput")}</legend>
          <Segmented
            label={t("annotationsOutput")}
            value={annotations}
            options={[
              { value: "include", label: t("includeAnnotations").replace(/ \(.*\)/, "") },
              { value: "exclude", label: t("excludeAnnotations") },
            ]}
            onChange={setAnnotations}
          />
        </fieldset>
        <fieldset className="nxdv-fieldset">
          <legend>{t("orientation")}</legend>
          <Segmented
            label={t("orientation")}
            value={orientation}
            options={[
              { value: "auto", label: t("auto") },
              { value: "portrait", label: t("portrait") },
              { value: "landscape", label: t("landscape") },
            ]}
            onChange={setOrientation}
          />
        </fieldset>
        <fieldset className="nxdv-fieldset">
          <legend>{t("scaling")}</legend>
          <Segmented
            label={t("scaling")}
            value={scaling}
            options={[
              { value: "fit", label: t("fitToPage") },
              { value: "actual", label: t("actualSize") },
            ]}
            onChange={setScaling}
          />
        </fieldset>
      </div>
      {error && (
        <p className="nxdv-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
