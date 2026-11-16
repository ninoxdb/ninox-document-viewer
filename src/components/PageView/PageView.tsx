import { memo, useRef, useState } from "react";
import { totalRotation, viewSize } from "../../lib/geometry";
import type { PageRef } from "../../lib/model/types";
import { isDragTool, isFieldTool, isInkTool, isTextMarkupTool } from "../../lib/tools";
import { useViewer, useViewerState } from "../context";
import { AnnotationLayer, FreeTextEditor, SelectionOverlay } from "./AnnotationLayer";
import { FormLayer } from "./FormLayer";
import { LinkLayer, SearchLayer } from "./OverlayLayers";
import { PageCanvas } from "./PageCanvas";
import { TextLayerView } from "./TextLayerView";
import { usePageInteraction } from "./usePageInteraction";

const ROTATE: Record<number, string | undefined> = {
  0: undefined,
  90: "rotate(90deg) translateY(-100%)",
  180: "rotate(180deg) translate(-100%, -100%)",
  270: "rotate(270deg) translateX(-100%)",
};

/**
 * One page with all of its layers. Content layers live in the unrotated page
 * box, which is rotated as a whole with CSS, so every layer shares one coordinate system.
 */
export const PageView = memo(function PageView({
  page,
  index,
  scale,
  visible,
}: {
  page: PageRef;
  index: number;
  scale: number;
  /** Near the viewport; only then are canvas and text rendered. */
  visible: boolean;
}) {
  const { t } = useViewer();
  const ref = useRef<HTMLDivElement>(null);
  const tool = useViewerState((s) => s.tool);
  const pending = useViewerState((s) => s.pending !== null);
  const [textLayer, setTextLayer] = useState<HTMLElement | null>(null);
  const { draft, startResize, handlers } = usePageInteraction(ref, page, scale);
  const size = viewSize(page, scale);
  const rotation = totalRotation(page);
  const drawing =
    pending ||
    isInkTool(tool) ||
    isDragTool(tool) ||
    isFieldTool(tool) ||
    tool === "eraser" ||
    tool === "polygon" ||
    tool === "polyline" ||
    tool === "note" ||
    tool === "insertText" ||
    tool === "check" ||
    tool === "cross" ||
    tool === "date" ||
    tool === "pan";
  const cursor = pending
    ? "copy"
    : tool === "pan"
      ? "grab"
      : tool === "eraser"
        ? "none"
        : drawing
          ? "crosshair"
          : undefined;

  return (
    <div
      ref={ref}
      className="nxdv-page"
      data-page-index={index}
      data-tool={tool}
      data-markup={isTextMarkupTool(tool) || undefined}
      role="region"
      aria-label={`${t("page")} ${index + 1}`}
      style={{ width: size.width, height: size.height, cursor }}
      {...handlers}
    >
      <div
        className="nxdv-page-space"
        style={
          {
            width: page.width * scale,
            height: page.height * scale,
            transform: ROTATE[rotation],
            "--total-scale-factor": scale,
            "--scale-round-x": "1px",
            "--scale-round-y": "1px",
          } as React.CSSProperties
        }
      >
        {visible && <PageCanvas page={page} scale={scale} />}
        {visible && page.source.kind === "pdf" && (
          <TextLayerView page={page} scale={scale} onReady={setTextLayer} />
        )}
        {visible && (
          <SearchLayer
            page={page}
            pageIndex={index}
            scale={scale}
            pageRef={ref}
            textLayer={textLayer}
          />
        )}
        <AnnotationLayer page={page} draft={draft} />
        {visible && page.source.kind === "pdf" && <LinkLayer page={page} scale={scale} />}
        <FormLayer page={page} scale={scale} />
        <SelectionOverlay page={page} scale={scale} onResizeStart={startResize} />
        <FreeTextEditor page={page} scale={scale} />
        {drawing && <div className="nxdv-tool-overlay" />}
      </div>
    </div>
  );
});
