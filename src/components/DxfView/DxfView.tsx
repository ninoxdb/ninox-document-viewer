import { FileText, Loader2, Maximize } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DxfDrawing, DxfPageImage } from "../../lib/dxf/viewer.browser";
import { withExtension } from "../../lib/fileType";
import {
  CloseButton,
  FullscreenButton,
  InfoButton,
  MainMenu,
  VersionsButton,
} from "../Chrome/MainMenu";
import { useViewer, useViewerState } from "../context";
import { IconButton } from "../ui/ui";

/** Resolution of exported and printed drawings. */
const EXPORT_DPI = 200;
const PRINT_DPI = 150;

async function pageToPdf(image: DxfPageImage, title: string): Promise<Uint8Array> {
  const { assemblePdf } = await import("../../lib/docx/docxToPdf");
  return assemblePdf(
    [
      {
        bytes: image.png,
        format: "png",
        pageWidthPt: image.page.widthPt,
        pageHeightPt: image.page.heightPt,
        imageTopPt: 0,
        imageHeightPt: image.page.heightPt,
      },
    ],
    { title, date: new Date() },
  );
}

/**
 * Read-only view of a DXF drawing with pan and zoom, a layer list, PDF export, printing and
 * "annotate as PDF". Exports and prints place the drawing on one A3 page as an image.
 *
 * @returns The view.
 */
export function DxfView() {
  const { runtime, controller, store, t, titleBar, allowSave } = useViewer();
  const fileName = useViewerState((s) => s.fileName);
  const containerRef = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState<DxfDrawing | null>(null);
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    const bytes = runtime.officeBytes;
    if (!container || !bytes) return;
    let cancelled = false;
    let opened: DxfDrawing | null = null;
    // A fresh target per run, so a superseded load that finishes late cannot touch this one.
    const target = document.createElement("div");
    target.className = "ndv-dxf-canvas";
    container.replaceChildren(target);
    setDrawing(null);
    setError(null);
    void import("../../lib/dxf/viewer.browser")
      .then(async ({ openDxf, WebGlUnavailableError }) => {
        try {
          return await openDxf(bytes, target);
        } catch (e) {
          throw e instanceof WebGlUnavailableError ? new Error(t("webglUnavailable")) : e;
        }
      })
      .then(
        (result) => {
          opened = result;
          if (cancelled) {
            result.destroy();
            return;
          }
          setVisible(Object.fromEntries(result.layers.map((l) => [l.name, l.visible])));
          setDrawing(result);
        },
        (e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)),
      );
    return () => {
      cancelled = true;
      opened?.destroy();
      target.remove();
    };
  }, [runtime, runtime.officeBytes, t]);

  const toggle = (name: string, show: boolean) => {
    drawing?.showLayer(name, show);
    setVisible((current) => ({ ...current, [name]: show }));
  };

  const render = async (dpi: number): Promise<DxfPageImage | null> => {
    if (!drawing) return null;
    const hidden = new Set(Object.keys(visible).filter((name) => !visible[name]));
    return drawing.renderPage(hidden, dpi);
  };

  const run = async (dpi: number, action: (image: DxfPageImage) => Promise<void>) => {
    setBusy(true);
    try {
      const image = await render(dpi);
      if (image) await action(image);
    } catch (e) {
      store.getState().toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const pdfName = withExtension(fileName, "pdf");
  const exportPdf = () =>
    void run(EXPORT_DPI, async (image) =>
      controller.saveFile(await pageToPdf(image, fileName), pdfName, "application/pdf"),
    );
  const { platform } = controller;
  const print = () =>
    void run(PRINT_DPI, async (image) =>
      platform.printPdf
        ? platform.printPdf(await pageToPdf(image, fileName), pdfName)
        : controller.printImages([
            {
              blob: new Blob([image.png as BlobPart], { type: "image/png" }),
              widthPt: image.page.widthPt,
              heightPt: image.page.heightPt,
            },
          ]),
    );
  const annotate = () => {
    const choice = controller.chooseFile();
    void run(EXPORT_DPI, async (image) =>
      controller.open(
        { bytes: await pageToPdf(image, fileName), name: pdfName },
        undefined,
        choice,
      ),
    );
  };

  // Layout effect: a passive one runs after paint, so a key pressed right after the drawing
  // appears would still call the previous render's actions, which see no drawing.
  useLayoutEffect(() => {
    runtime.setOfficeActions({ exportPdf, print });
    return () => runtime.setOfficeActions(null);
  });

  const ready = drawing !== null && !busy;
  return (
    <div className="ndv-docx ndv-dxf">
      <div className="ndv-docx-bar">
        {!titleBar && <MainMenu />}
        <span className="ndv-docx-badge">
          <FileText size={16} aria-hidden="true" /> {t("dxfReadOnly")}
        </span>
        {busy && (
          <span className="ndv-docx-progress" aria-live="polite">
            <Loader2 size={14} className="ndv-spin" /> {t("renderingDrawing")}
          </span>
        )}
        <IconButton
          label={t("fitDrawing")}
          icon={<Maximize size={16} />}
          disabled={!drawing}
          onClick={() => drawing?.fit()}
        />
        {allowSave && (
          <IconButton
            label={t("exportPdf")}
            text={t("exportPdf")}
            icon={<FileText size={16} />}
            disabled={!ready}
            onClick={exportPdf}
          />
        )}
        <IconButton
          className="ndv-btn-primary"
          label={t("openAsPdf")}
          text={t("openAsPdf")}
          icon={<FileText size={16} />}
          disabled={!ready}
          onClick={annotate}
        />
        {!titleBar && (
          <>
            <VersionsButton />
            <InfoButton />
            <FullscreenButton />
            <CloseButton />
          </>
        )}
      </div>
      {error && (
        <p className="ndv-error" role="alert">
          {error}
        </p>
      )}
      <div className="ndv-dxf-body">
        <div ref={containerRef} className="ndv-dxf-stage" />
        {/* Shown while loading too: a panel appearing later would shrink the fitted view. */}
        <section className="ndv-dxf-layers" aria-label={t("layers")}>
          <h2 className="ndv-panel-title">{t("layers")}</h2>
          {drawing && (
            <ul className="ndv-tree">
              {drawing.layers.map((layer) => (
                <li key={layer.name}>
                  <label className="ndv-layer">
                    <input
                      type="checkbox"
                      checked={visible[layer.name] ?? true}
                      onChange={(e) => toggle(layer.name, e.target.checked)}
                    />
                    <span
                      className="ndv-layer-swatch"
                      style={{ background: layer.color }}
                      aria-hidden="true"
                    />
                    {layer.displayName}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
