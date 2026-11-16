import { AnnotationType } from "pdfjs-dist/legacy/build/pdf.mjs";
import { useEffect, useState, type RefObject } from "react";
import { pdfRectToPageSpace, rectFromPoints, viewToPdf, type ViewRect } from "../../lib/geometry";
import type { PageRef, PdfRect } from "../../lib/model/types";
import { mergeLineBoxes } from "../../lib/textSelection";
import { selectDoc } from "../../state/store";
import { useViewer, useViewerState } from "../context";
import { textLayers } from "./textLayers";

interface LinkInfo {
  rect: PdfRect;
  url: string | null;
  pageIndex: number | null;
}

/** Clickable links of the source PDF (external URLs and internal jumps). */
export function LinkLayer({ page, scale }: { page: PageRef; scale: number }) {
  const { runtime, controller } = useViewer();
  const doc = useViewerState(selectDoc);
  const tool = useViewerState((s) => s.tool);
  const [links, setLinks] = useState<LinkInfo[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const pdfPage = await runtime.getPdfPage(page);
      if (!pdfPage || page.source.kind !== "pdf") return;
      const pdfDoc = runtime.pdfDocs.get(page.source.sourceKey);
      const items = (await pdfPage.getAnnotations({ intent: "display" })) as Array<{
        annotationType: number;
        rect: number[];
        url?: string;
        dest?: unknown;
      }>;
      const result: LinkInfo[] = [];
      for (const item of items) {
        if (item.annotationType !== AnnotationType.LINK) continue;
        const rect = rectFromPoints(
          { x: item.rect[0], y: item.rect[1] },
          { x: item.rect[2], y: item.rect[3] },
        );
        if (item.url) {
          result.push({ rect, url: item.url, pageIndex: null });
          continue;
        }
        if (!item.dest || !pdfDoc) continue;
        try {
          const dest =
            typeof item.dest === "string" ? await pdfDoc.getDestination(item.dest) : item.dest;
          const target = Array.isArray(dest) ? dest[0] : null;
          const index =
            typeof target === "number"
              ? target
              : target && typeof target === "object"
                ? await pdfDoc.getPageIndex(target as { num: number; gen: number })
                : null;
          if (index !== null) result.push({ rect, url: null, pageIndex: index });
        } catch {
          // Broken destinations are common in generated PDFs; such links are simply not clickable.
        }
      }
      if (!cancelled) setLinks(result);
    })();
    return () => {
      cancelled = true;
    };
  }, [page, runtime]);

  if (links.length === 0 || tool !== "select" || !doc) return null;
  const sourceKey = page.source.kind === "pdf" ? page.source.sourceKey : "";
  return (
    <div className="nxdv-link-layer">
      {links.map((link, i) => {
        const box = pdfRectToPageSpace(page, scale, link.rect);
        const style = { left: box.left, top: box.top, width: box.width, height: box.height };
        if (link.url) {
          return (
            <a
              key={i}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              style={style}
              aria-label={link.url}
              data-tooltip={link.url}
            />
          );
        }
        const targetIndex = doc.pages.findIndex(
          (p) =>
            p.source.kind === "pdf" &&
            p.source.sourceKey === sourceKey &&
            p.source.index === link.pageIndex,
        );
        if (targetIndex < 0) return null;
        return (
          <a
            key={i}
            href={`#page=${targetIndex + 1}`}
            style={style}
            onClick={(e) => {
              e.preventDefault();
              controller.goToPage(targetIndex);
            }}
          />
        );
      })}
    </div>
  );
}

/** Highlights search matches on a page, using the text layer's glyph positions. */
export function SearchLayer({
  page,
  pageIndex,
  scale,
  pageRef,
  textLayer,
}: {
  page: PageRef;
  pageIndex: number;
  scale: number;
  pageRef: RefObject<HTMLDivElement | null>;
  textLayer: HTMLElement | null;
}) {
  const { runtime } = useViewer();
  const search = useViewerState((s) => s.search);
  const [boxes, setBoxes] = useState<Array<{ box: ViewRect; active: boolean }>>([]);

  useEffect(() => {
    const layer = textLayer ? textLayers.get(textLayer) : undefined;
    const pageEl = pageRef.current;
    const matches = search.open ? search.matches.filter((m) => m.pageIndex === pageIndex) : [];
    if (!layer || !pageEl || matches.length === 0) {
      setBoxes([]);
      return;
    }
    let cancelled = false;
    void runtime.getPageText(page).then(({ itemStarts }) => {
      if (cancelled) return;
      const divs = layer.textDivs;
      const strs = layer.textContentItemsStr;
      const pageBox = pageEl.getBoundingClientRect();
      const result: Array<{ box: ViewRect; active: boolean }> = [];
      for (const match of matches) {
        const active = search.matches[search.active] === match;
        const clientBoxes = [];
        for (let i = 0; i < itemStarts.length && i < divs.length; i++) {
          const start = itemStarts[i];
          const end = start + strs[i].length;
          if (end <= match.start || start >= match.end) continue;
          const node = divs[i].firstChild;
          if (!node) continue;
          const range = document.createRange();
          range.setStart(node, Math.max(0, match.start - start));
          range.setEnd(node, Math.min(strs[i].length, match.end - start));
          for (const r of range.getClientRects()) {
            clientBoxes.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
          }
        }
        for (const line of mergeLineBoxes(clientBoxes)) {
          const a = viewToPdf(page, scale, {
            x: line.left - pageBox.left,
            y: line.top - pageBox.top,
          });
          const b = viewToPdf(page, scale, {
            x: line.right - pageBox.left,
            y: line.bottom - pageBox.top,
          });
          result.push({ box: pdfRectToPageSpace(page, scale, rectFromPoints(a, b)), active });
        }
      }
      setBoxes(result);
    });
    return () => {
      cancelled = true;
    };
  }, [search, page, pageIndex, scale, textLayer, pageRef, runtime]);

  if (boxes.length === 0) return null;
  return (
    <div className="nxdv-search-layer" aria-hidden="true">
      {boxes.map(({ box, active }, i) => (
        <span
          key={i}
          data-active={active || undefined}
          style={{
            left: box.left - 1,
            top: box.top - 1,
            width: box.width + 2,
            height: box.height + 2,
          }}
        />
      ))}
    </div>
  );
}
