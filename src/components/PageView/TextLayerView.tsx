import { TextLayer } from "pdfjs-dist/legacy/build/pdf.mjs";
import { useEffect, useRef } from "react";
import type { PageRef } from "../../lib/model/types";
import { textLayers } from "./textLayers";
import { useViewer } from "../context";

/**
 * Invisible, selectable text over the page, rendered by pdf.js. Enables text
 * selection, copy, text markup tools and search highlighting.
 */
export function TextLayerView({
  page,
  scale,
  onReady,
}: {
  page: PageRef;
  scale: number;
  onReady?: (layer: HTMLElement) => void;
}) {
  const { runtime } = useViewer();
  const ref = useRef<HTMLDivElement>(null);
  const layerRef = useRef<TextLayer | null>(null);
  const scaleRef = useRef(scale);
  useEffect(() => {
    scaleRef.current = scale;
  });

  useEffect(() => {
    let cancelled = false;
    const container = ref.current;
    if (!container || page.source.kind !== "pdf") return;
    void (async () => {
      const pdfPage = await runtime.getPdfPage(page);
      if (!pdfPage || cancelled) return;
      const layer = new TextLayer({
        textContentSource: pdfPage.streamTextContent({ includeMarkedContent: true }),
        container,
        viewport: pdfPage.getViewport({ scale: scaleRef.current, rotation: 0 }),
      });
      layerRef.current = layer;
      try {
        await layer.render();
      } catch {
        return;
      }
      if (cancelled) return;
      const end = document.createElement("div");
      end.className = "endOfContent";
      container.append(end);
      textLayers.set(container, layer);
      onReady?.(container);
    })();
    return () => {
      cancelled = true;
      layerRef.current?.cancel();
      layerRef.current = null;
      container.replaceChildren();
    };
    // The layer is rebuilt only when the page content changes; zoom uses update().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.source, runtime]);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || page.source.kind !== "pdf") return;
    void runtime.getPdfPage(page).then((pdfPage) => {
      if (pdfPage) layer.update({ viewport: pdfPage.getViewport({ scale, rotation: 0 }) });
    });
  }, [scale, page, runtime]);

  return <div ref={ref} className="textLayer" />;
}
