import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  FilePlus,
  FileX,
  Maximize2,
  Minimize2,
  RotateCcw,
  RotateCw,
  StickyNote,
} from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import { totalRotation } from "../../lib/geometry";
import { createId } from "../../lib/model/id";
import { deletePages, movePages, rotatePages, toggleBookmark } from "../../lib/model/mutations";
import type { PageRef } from "../../lib/model/types";
import { readFile } from "../../state/controller.browser";
import { commitDelete, selectDoc } from "../../state/store";
import { AnnotationShape } from "../annotations/AnnotationShape";
import {
  usePageLayers,
  useStructuralBlockReason,
  useViewer,
  useViewerState,
  useViewerStateShallow,
} from "../context";
import { IconButton } from "../ui/ui";
import { useSidebarWidth } from "./sidebarWidth";

/** Thumbnail width in the expanded grid and on phones. */
const THUMB_WIDTH = 120;
/** Panel padding left of fitted thumbnails: list padding, button padding and border, scrollbar. */
const FIT_INSET = 44;
const SIZE_MIN = 80;
const SIZE_MAX = 300;

const Thumbnail = memo(function Thumbnail({ page, width }: { page: PageRef; width: number }) {
  const { runtime } = useViewer();
  const pageAnnotations = useViewerStateShallow((s) =>
    s.settings.showAnnotations
      ? (selectDoc(s)?.annotations.filter((a) => a.pageId === page.id) ?? [])
      : [],
  );
  const layers = usePageLayers(page);
  const [url, setUrl] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  // Rendered in 20 px steps, so small width changes reuse the image (U3).
  const renderWidth = Math.ceil(width / 20) * 20;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        void runtime.getThumbnail(page, renderWidth, layers).then(
          (u) => !cancelled && setUrl(u),
          () => undefined,
        );
      },
      { rootMargin: "400px" },
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [page, runtime, layers, renderWidth]);

  const rotation = totalRotation(page);
  const quarter = rotation % 180 !== 0;
  const ratio = quarter ? page.width / page.height : page.height / page.width;
  const scale = width / (quarter ? page.height : page.width);
  const innerWidth = page.width * scale;
  const innerHeight = page.height * scale;
  const transform =
    rotation === 90
      ? "rotate(90deg) translateY(-100%)"
      : rotation === 180
        ? "rotate(180deg) translate(-100%, -100%)"
        : rotation === 270
          ? "rotate(270deg) translateX(-100%)"
          : undefined;

  return (
    <div ref={ref} className="ndv-thumb-canvas" style={{ width, height: width * ratio }}>
      <div
        style={{
          width: innerWidth,
          height: innerHeight,
          transform,
          transformOrigin: "0 0",
          position: "absolute",
        }}
      >
        {url && (
          <img src={url} alt="" draggable={false} style={{ width: "100%", height: "100%" }} />
        )}
        {/* Highlights multiply with the page, everything else covers it, as in the page view. */}
        {[true, false].map((multiply) => {
          const shown = pageAnnotations.filter((a) => (a.type === "highlight") === multiply);
          return (
            shown.length > 0 && (
              <svg
                key={String(multiply)}
                viewBox={`0 0 ${page.width} ${page.height}`}
                preserveAspectRatio="none"
                className="ndv-thumb-annotations"
                aria-hidden="true"
                style={multiply ? { mixBlendMode: "multiply" } : undefined}
              >
                <g
                  transform={`matrix(1 0 0 -1 ${-(page.originX ?? 0)} ${page.height + (page.originY ?? 0)})`}
                >
                  {shown.map((a) => (
                    <AnnotationShape key={a.id} annotation={a} />
                  ))}
                </g>
              </svg>
            )
          );
        })}
      </div>
    </div>
  );
});

/** Page thumbnails with page operations: reorder, rotate, delete, insert, bookmark. */
export function PagesPanel() {
  const { store, controller, t, readOnly } = useViewer();
  const blocked = useStructuralBlockReason();
  const doc = useViewerState(selectDoc);
  const current = useViewerState((s) => s.currentPage);
  const selectedIds = useViewerState((s) => s.selectedPageIds);
  const expanded = useViewerState((s) => s.settings.leftSidebar.expanded);
  const isMobile = useViewerState((s) => s.isMobile);
  const thumbnailSize = useViewerState((s) => s.settings.thumbnailSize);
  const panelWidth = useSidebarWidth("left").width;
  // Slider position while it is dragged; stored on release (U3).
  const [draft, setDraft] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const dragIds = useRef<string[] | null>(null);
  if (!doc) return null;
  const pages = doc.pages;
  const state = store.getState;
  const selection =
    selectedIds.length > 0 ? selectedIds : pages[current] ? [pages[current].id] : [];
  const bookmarked = new Set(doc.bookmarks.map((b) => b.pageId));
  const fit = thumbnailSize === "fit";
  const thumbWidth =
    expanded || (fit && isMobile) ? THUMB_WIDTH : fit ? panelWidth - FIT_INSET : thumbnailSize;
  const sliderValue = draft ?? Math.min(SIZE_MAX, Math.max(SIZE_MIN, thumbWidth));
  // Releasing the slider picks its size even when unmoved; keys commit only after a change.
  const commitSize = (value: number | null) => {
    if (value !== null) state().updateSettings({ thumbnailSize: value });
    setDraft(null);
  };

  const selectPage = (e: React.MouseEvent, index: number) => {
    const id = pages[index].id;
    if (e.shiftKey && selection.length > 0) {
      const anchor = pages.findIndex((p) => p.id === selection[0]);
      const [a, b] = anchor < index ? [anchor, index] : [index, anchor];
      store.setState({ selectedPageIds: pages.slice(a, b + 1).map((p) => p.id) });
    } else if (e.metaKey || e.ctrlKey) {
      store.setState({
        selectedPageIds: selection.includes(id)
          ? selection.filter((x) => x !== id)
          : [...selection, id],
      });
    } else {
      store.setState({ selectedPageIds: [id] });
      controller.goToPage(index, "smooth");
      if (isMobile) state().setLeftSidebar({ open: false });
    }
  };

  const remove = () => {
    if (selection.length >= pages.length) {
      state().toast(t("cannotDeleteLast"), "error");
      return;
    }
    const message =
      selection.length === 1
        ? t("pageDeleted", { page: pages.findIndex((p) => p.id === selection[0]) + 1 })
        : t("pagesDeleted", { count: selection.length });
    void commitDelete(store, (d) => deletePages(d, selection), message);
    store.setState({ selectedPageIds: [] });
  };

  const move = (delta: number) => {
    const indices = selection
      .map((id) => pages.findIndex((p) => p.id === id))
      .sort((a, b) => a - b);
    const target =
      delta < 0
        ? Math.max(0, indices[0] - 1)
        : Math.min(pages.length, indices[indices.length - 1] + 2);
    state().commit((d) => movePages(d, selection, target));
  };

  const onDrop = async (e: React.DragEvent, index: number) => {
    e.preventDefault();
    setDragOver(null);
    if (dragIds.current) {
      const ids = dragIds.current;
      dragIds.current = null;
      state().commit((d) => movePages(d, ids, index));
      return;
    }
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0)
      await controller.insertFiles(await Promise.all(files.map(readFile)), index);
  };

  return (
    <div className="ndv-pages-panel" data-expanded={expanded || undefined}>
      <div className="ndv-panel-toolbar">
        {!readOnly && (
          <>
            <IconButton
              disabledReason={blocked}
              label={t("rotateLeft")}
              icon={<RotateCcw size={16} />}
              onClick={() => state().commit((d) => rotatePages(d, selection, -90))}
            />
            <IconButton
              disabledReason={blocked}
              label={t("rotateRight")}
              icon={<RotateCw size={16} />}
              onClick={() => state().commit((d) => rotatePages(d, selection, 90))}
            />
            <IconButton
              disabledReason={blocked}
              label={t("movePageUp")}
              icon={<ArrowUp size={16} />}
              onClick={() => move(-1)}
            />
            <IconButton
              disabledReason={blocked}
              label={t("movePageDown")}
              icon={<ArrowDown size={16} />}
              onClick={() => move(1)}
            />
            <IconButton
              disabledReason={blocked}
              label={
                selection.length > 1
                  ? t("deletePages", { count: selection.length })
                  : t("deletePage")
              }
              icon={<FileX size={16} />}
              onClick={remove}
            />
            <IconButton
              disabledReason={blocked}
              label={t("insertPages")}
              icon={<FilePlus size={16} />}
              onClick={() => void controller.pickAndInsert(current + 1)}
            />
            <IconButton
              disabledReason={blocked}
              label={t("insertBlank")}
              icon={<StickyNote size={16} />}
              onClick={() => controller.insertBlankPage(current + 1)}
            />
          </>
        )}
        <IconButton
          label={expanded ? t("collapse") : t("expand")}
          icon={expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          pressed={expanded}
          onClick={() => state().setLeftSidebar({ expanded: !expanded })}
        />
      </div>
      {!expanded && (
        <div className="ndv-thumb-size">
          <label>
            <input
              type="checkbox"
              checked={fit}
              onChange={(e) =>
                state().updateSettings({ thumbnailSize: e.target.checked ? "fit" : sliderValue })
              }
            />
            {t("fitWidth")}
          </label>
          <input
            type="range"
            aria-label={t("thumbnailSize")}
            min={SIZE_MIN}
            max={SIZE_MAX}
            step={10}
            value={sliderValue}
            onChange={(e) => setDraft(Number(e.target.value))}
            onPointerUp={(e) => commitSize(Number(e.currentTarget.value))}
            onKeyUp={() => commitSize(draft)}
            onBlur={() => commitSize(draft)}
          />
        </div>
      )}
      <ol
        className="ndv-thumbs"
        aria-label={t("pages")}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = dragIds.current ? "move" : "copy";
        }}
        onDragLeave={() => setDragOver(null)}
        onDrop={(e) => void onDrop(e, dragOver ?? pages.length)}
        onKeyDown={(e) => {
          if (e.key === "Delete" || e.key === "Backspace") {
            e.preventDefault();
            e.stopPropagation();
            remove();
          }
        }}
      >
        {pages.map((page, index) => {
          const selected = selection.includes(page.id);
          return (
            <li
              key={page.id}
              className="ndv-thumb"
              data-current={index === current || undefined}
              data-selected={selected || undefined}
              data-drop={dragOver === index || undefined}
              draggable
              onDragStart={(e) => {
                dragIds.current = selected ? selection : [page.id];
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(index));
              }}
              onDragEnd={() => {
                dragIds.current = null;
                setDragOver(null);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                const box = e.currentTarget.getBoundingClientRect();
                const after = expanded
                  ? e.clientX > box.left + box.width / 2
                  : e.clientY > box.top + box.height / 2;
                setDragOver(index + (after ? 1 : 0));
              }}
            >
              <button
                type="button"
                className="ndv-thumb-button"
                data-tooltip={`${t("page")} ${index + 1}`}
                aria-current={index === current ? "page" : undefined}
                aria-pressed={selected}
                onClick={(e) => selectPage(e, index)}
              >
                <Thumbnail page={page} width={thumbWidth} />
                {/* Named by hidden text, not aria-label: axe flags an aria-label that differs from
                    the text drawn on the thumbnail (label-content-name-mismatch). */}
                <span className="ndv-sr-only">{`${t("page")} ${index + 1}`}</span>
              </button>
              <span className="ndv-thumb-footer">
                <span>{index + 1}</span>
                <button
                  type="button"
                  className="ndv-thumb-bookmark"
                  aria-label={bookmarked.has(page.id) ? t("removeBookmark") : t("bookmarkPage")}
                  aria-pressed={bookmarked.has(page.id)}
                  data-tooltip={bookmarked.has(page.id) ? t("removeBookmark") : t("bookmarkPage")}
                  onClick={() =>
                    state().commit((d) =>
                      toggleBookmark(d, {
                        id: createId(),
                        pageId: page.id,
                        title: t("bookmarkTitle", { page: index + 1 }),
                        createdAt: new Date().toISOString(),
                      }),
                    )
                  }
                >
                  <Bookmark size={14} />
                </button>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
