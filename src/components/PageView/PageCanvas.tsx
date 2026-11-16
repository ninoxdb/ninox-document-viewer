import { AnnotationMode, type RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import { useEffect, useRef, useState } from "react";
import type { PageRef } from "../../lib/model/types";
import { usePageLayers, useViewer } from "../context";

// iOS Safari refuses canvases above ~16.7 million pixels.
const MAX_CANVAS_PIXELS = 16_000_000;

/**
 * Renders the page content (pdf.js canvas or image) in the unrotated page box.
 * Keeps the previous bitmap stretched while a new zoom level renders, so zooming never flashes white.
 */
export function PageCanvas({ page, scale }: { page: PageRef; scale: number }) {
  const { runtime } = useViewer();
  const layers = usePageLayers(page);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    if (page.source.kind !== "pdf") return;
    let task: RenderTask | null = null;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const pdfPage = await runtime.getPdfPage(page);
      const canvas = canvasRef.current;
      if (!pdfPage || !canvas || cancelled) return;
      const dpr = window.devicePixelRatio || 1;
      let outputScale = scale * dpr;
      const pixels = page.width * page.height * outputScale * outputScale;
      if (pixels > MAX_CANVAS_PIXELS) outputScale *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);
      const viewport = pdfPage.getViewport({ scale: outputScale, rotation: 0 });
      // Render off-screen first, then swap, so the old bitmap stays until the new one is ready.
      const offscreen = document.createElement("canvas");
      offscreen.width = Math.floor(viewport.width);
      offscreen.height = Math.floor(viewport.height);
      const ctx = offscreen.getContext("2d");
      if (!ctx) return;
      task = pdfPage.render({
        canvas: offscreen,
        canvasContext: ctx,
        viewport,
        annotationMode: AnnotationMode.ENABLE_FORMS,
        optionalContentConfigPromise: runtime.optionalContent(page, layers),
      });
      try {
        await task.promise;
      } catch {
        return; // cancelled by a newer render
      }
      if (cancelled) return;
      canvas.width = offscreen.width;
      canvas.height = offscreen.height;
      canvas.getContext("2d")?.drawImage(offscreen, 0, 0);
      setRendered(true);
    }, 30);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      task?.cancel();
    };
  }, [page, scale, runtime, layers]);

  if (page.source.kind === "image") {
    return (
      <img
        className="nxdv-page-image"
        src={runtime.imageUrls.get(page.source.sourceKey)}
        alt=""
        draggable={false}
      />
    );
  }
  if (page.source.kind === "blank") return null;
  return (
    <canvas
      ref={canvasRef}
      className="nxdv-page-canvas"
      data-rendered={rendered || undefined}
      aria-hidden="true"
    />
  );
}
