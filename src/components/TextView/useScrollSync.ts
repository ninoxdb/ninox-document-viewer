import { useEffect } from "react";
import type { TextEditor } from "../../lib/text/editor.browser";
import {
  buildScrollAnchors,
  mapScrollPosition,
  type ScrollAnchor,
} from "../../lib/text/scrollSync";

type Pane = keyof ScrollAnchor;

const ACTIVATING_EVENTS = ["pointerenter", "pointerdown", "focusin", "wheel", "touchstart"];

/** Pairs every visible preview block with the position of its source line. */
function measureAnchors(
  editor: Pick<TextEditor, "scrollElement" | "lineTop">,
  preview: HTMLElement,
): ScrollAnchor[] {
  const source = editor.scrollElement;
  const previewTop = preview.getBoundingClientRect().top;
  const points = Array.from(preview.querySelectorAll<HTMLElement>("[data-source-line]")).flatMap(
    (element) => {
      // Blocks inside collapsed sections are not rendered and have no position.
      if (element.getClientRects().length === 0) return [];
      const sourceTop = editor.lineTop(Number(element.dataset.sourceLine));
      if (sourceTop === null) return [];
      const previewOffset = element.getBoundingClientRect().top - previewTop + preview.scrollTop;
      return [{ source: sourceTop, preview: previewOffset }];
    },
  );
  return buildScrollAnchors(
    points,
    source.scrollHeight - source.clientHeight,
    preview.scrollHeight - preview.clientHeight,
  );
}

/**
 * Keeps the source editor and the preview pane of the split view scrolled to the same Markdown
 * block.
 *
 * @param enabled - Whether both panes are shown and syncing is switched on.
 * @param editor - The source editor, or null while it loads.
 * @param preview - The scrolling preview pane, or null when it is not shown.
 * @param content - Changes whenever either pane's rendering may change.
 */
export function useScrollSync(
  enabled: boolean,
  editor: Pick<TextEditor, "scrollElement" | "lineTop"> | null,
  preview: HTMLElement | null,
  content: unknown,
): void {
  useEffect(() => {
    if (!enabled || !editor || !preview) return;
    const source = editor.scrollElement;
    let anchors: ScrollAnchor[] | null = null;
    let frame = 0;
    // Only the pane the user works in drives the other one, so the scroll events caused by
    // syncing never bounce back.
    let active: Pane = "source";
    const panes = { source, preview };
    const syncFrom = (pane: Pane) => {
      anchors ??= measureAnchors(editor, preview);
      const other = pane === "source" ? preview : source;
      other.scrollTop = mapScrollPosition(anchors, pane, panes[pane].scrollTop);
    };
    // Content changed size (editing, folding, the editor replacing estimated line heights with
    // measured ones): re-measure and re-align to the pane the user works in.
    const observer = new ResizeObserver(() => {
      anchors = null;
      syncFrom(active);
    });
    for (const pane of [source, preview]) {
      observer.observe(pane);
      for (const child of pane.children) observer.observe(child);
    }
    const removers = (["source", "preview"] as const).map((pane) => {
      const element = panes[pane];
      const activate = () => {
        active = pane;
      };
      const onScroll = () => {
        if (active !== pane) return;
        syncFrom(pane);
        // The editor measures lines only near its viewport; once it has re-measured after the
        // jump, line positions are exact, so correct the target once.
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => {
            anchors = null;
            syncFrom(pane);
          });
        });
      };
      for (const type of ACTIVATING_EVENTS)
        element.addEventListener(type, activate, { passive: true });
      element.addEventListener("scroll", onScroll, { passive: true });
      return () => {
        for (const type of ACTIVATING_EVENTS) element.removeEventListener(type, activate);
        element.removeEventListener("scroll", onScroll);
      };
    });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const remove of removers) remove();
    };
  }, [enabled, editor, preview, content]);
}
