import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { viewSize } from "../../lib/geometry";
import { selectDoc } from "../../state/store";
import { useViewer, useViewerState } from "../context";
import { PageView } from "../PageView/PageView";

/** Space around and between pages in CSS pixels. */
export const PAGE_GAP = 12;
export const PAGE_MARGIN = 16;

/**
 * Scrollable column of pages. Only pages near the viewport render their
 * canvas and text; the others are sized placeholders, so documents with
 * thousands of pages stay responsive.
 */
export function DocumentView() {
  const { store, controller } = useViewer();
  const doc = useViewerState(selectDoc);
  const zoom = useViewerState((s) => s.zoom);
  const zoomMode = useViewerState((s) => s.settings.zoomMode);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<[number, number]>([0, 2]);
  const pages = useMemo(() => doc?.pages ?? [], [doc?.pages]);

  const layout = useMemo(() => {
    let top = PAGE_MARGIN;
    let maxWidth = 0;
    const tops: number[] = [];
    for (const page of pages) {
      const size = viewSize(page, zoom);
      tops.push(top);
      top += size.height + PAGE_GAP;
      maxWidth = Math.max(maxWidth, size.width);
    }
    return { tops, height: top - PAGE_GAP + PAGE_MARGIN, width: maxWidth + PAGE_MARGIN * 2 };
  }, [pages, zoom]);

  const update = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || pages.length === 0) return;
    const { tops } = layout;
    const viewTop = el.scrollTop;
    const viewBottom = viewTop + el.clientHeight;
    const buffer = el.clientHeight;
    let first = 0;
    while (first < tops.length - 1 && tops[first + 1] < viewTop - buffer) first++;
    let last = first;
    while (last < tops.length - 1 && tops[last + 1] < viewBottom + buffer) last++;
    setRange((r) => (r[0] === first && r[1] === last ? r : [first, last]));
    const center = viewTop + el.clientHeight / 3;
    let current = 0;
    while (current < tops.length - 1 && tops[current + 1] <= center) current++;
    if (store.getState().currentPage !== current) store.setState({ currentPage: current });
  }, [layout, pages.length, store]);

  useEffect(() => {
    controller.registerScroller(scrollerRef.current, layout.tops);
    return () => controller.registerScroller(null, []);
  }, [controller, layout.tops]);

  useLayoutEffect(() => {
    controller.restoreZoomAnchor();
    update();
  }, [layout, controller, update]);

  // Keep fit-width / fit-page when the window or sidebars change size.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (zoomMode !== "custom") controller.applyZoomMode(zoomMode);
      update();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [zoomMode, controller, update]);

  // Ctrl/⌘ + wheel and trackpad pinch zoom around the pointer.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
      controller.zoomTo(store.getState().zoom * factor, { x: e.clientX, y: e.clientY });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    // Safari (macOS trackpad and iOS) reports pinches as non-standard gesture events.
    type GestureEvent = Event & { scale: number; clientX: number; clientY: number };
    let startZoom = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      startZoom = store.getState().zoom;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as GestureEvent;
      controller.zoomTo(startZoom * g.scale, { x: g.clientX, y: g.clientY });
    };
    el.addEventListener("gesturestart", onGestureStart);
    el.addEventListener("gesturechange", onGestureChange);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
    };
  }, [controller, store]);

  // Two-finger pinch on touch screens.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "touch") return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: store.getState().zoom };
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      controller.zoomTo((pinch.current.zoom * distance) / pinch.current.distance, {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
      });
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  return (
    <div
      ref={scrollerRef}
      className="nxdv-scroller"
      onScroll={() => {
        update();
        controller.scrolled();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      // Focusable so keyboard users can scroll the pages (axe scrollable-region-focusable).
      tabIndex={0}
    >
      <div className="nxdv-pages" style={{ height: layout.height, minWidth: layout.width }}>
        {pages.map((page, i) => {
          const visible = i >= range[0] && i <= range[1];
          const size = viewSize(page, zoom);
          return (
            <div
              key={page.id}
              className="nxdv-page-slot"
              style={{ top: layout.tops[i], width: size.width, height: size.height }}
            >
              {visible ? (
                <PageView page={page} index={i} scale={zoom} visible={visible} />
              ) : (
                <div
                  className="nxdv-page nxdv-page-placeholder"
                  style={{ width: size.width, height: size.height }}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
