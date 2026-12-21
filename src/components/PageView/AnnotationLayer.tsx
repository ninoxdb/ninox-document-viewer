import { MessageSquare, SlidersHorizontal, Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { createPoly } from "../../lib/annotations/create";
import { canEdit } from "../../lib/annotations/ownership";
import { pdfRectToPageSpace } from "../../lib/geometry";
import { deleteAnnotations, updateAnnotation } from "../../lib/model/mutations";
import type { Annotation, DocumentModel, FreeTextAnnotation, PageRef } from "../../lib/model/types";
import { commitDelete, selectDoc } from "../../state/store";
import { AnnotationShape } from "../annotations/AnnotationShape";
import { cssFont } from "../annotations/fonts";
import { useViewer, useViewerState } from "../context";
import { IconButton } from "../ui/ui";
import type { Draft, Handle } from "./usePageInteraction";

const BOX_HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/** SVG layer with all annotations of a page plus the in-progress drawing. */
export function AnnotationLayer({ page, draft }: { page: PageRef; draft: Draft | null }) {
  const doc = useViewerState(selectDoc);
  const editingId = useViewerState((s) => s.editingId);
  const show = useViewerState((s) => s.settings.showAnnotations);
  const tool = useViewerState((s) => s.tool);
  const author = useViewerState((s) => s.settings.author);
  const style = useViewerState((s) =>
    s.tool === "polygon" || s.tool === "polyline" ? s.settings.toolStyles[s.tool] : null,
  );
  const ox = page.originX ?? 0;
  const oy = page.originY ?? 0;
  const annotations = show ? (doc?.annotations.filter((a) => a.pageId === page.id) ?? []) : [];

  let draftNode: React.ReactNode = null;
  if (draft?.kind === "annotation") {
    draftNode = <AnnotationShape annotation={draft.annotation} />;
  } else if (draft?.kind === "rect" || draft?.kind === "ghost") {
    const [x1, y1, x2, y2] = draft.rect;
    draftNode = (
      <rect
        className={draft.kind === "ghost" ? "ndv-ghost" : "ndv-draft-rect"}
        x={x1}
        y={y1}
        width={x2 - x1}
        height={y2 - y1}
      />
    );
  } else if (draft?.kind === "poly" && style && (tool === "polygon" || tool === "polyline")) {
    const vertices = draft.cursor ? [...draft.vertices, draft.cursor] : draft.vertices;
    if (vertices.length >= 2) {
      const now = new Date().toISOString();
      draftNode = (
        <AnnotationShape
          annotation={createPoly({ pageId: page.id, author, now }, tool, style, vertices)}
        />
      );
    }
  } else if (draft?.kind === "eraser") {
    draftNode = <circle className="ndv-eraser" cx={draft.at.x} cy={draft.at.y} r={draft.radius} />;
  }

  const transform = `matrix(1 0 0 -1 ${-ox} ${page.height + oy})`;
  const highlights = annotations.filter((a) => a.type === "highlight");
  return (
    <>
      {/* Highlights multiply with the page content, like a real text marker; this
          only works on an SVG that is not isolated from the canvas, hence a separate layer. */}
      {highlights.length > 0 && (
        <svg
          className="ndv-annotations ndv-annotations-multiply"
          viewBox={`0 0 ${page.width} ${page.height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <g transform={transform}>
            {highlights.map((a) => (
              <AnnotationShape key={a.id} annotation={a} />
            ))}
          </g>
        </svg>
      )}
      <svg
        className="ndv-annotations"
        viewBox={`0 0 ${page.width} ${page.height}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <g transform={transform}>
          {annotations.map((a) =>
            a.type === "highlight" || (a.id === editingId && a.type === "freetext") ? null : (
              <AnnotationShape key={a.id} annotation={a} />
            ),
          )}
          {draftNode}
        </g>
      </svg>
    </>
  );
}

/** Dashed boxes and handles around the selected annotations of a page. */
export function SelectionOverlay({
  page,
  scale,
  onResizeStart,
}: {
  page: PageRef;
  scale: number;
  onResizeStart: (e: React.PointerEvent, annotation: Annotation, handle: Handle) => void;
}) {
  const doc = useViewerState(selectDoc);
  const selection = useViewerState((s) => s.selection);
  const editingId = useViewerState((s) => s.editingId);
  const identity = useViewerState((s) => s.identity);
  if (!doc || selection?.kind !== "annotation") return null;
  const selected = doc.annotations.filter(
    (a) => a.pageId === page.id && selection.ids.includes(a.id),
  );
  // AP1.5: a selection of more than one also gets one dashed box around the group.
  const group =
    selected.length > 1 &&
    pdfRectToPageSpace(page, scale, [
      Math.min(...selected.map((a) => a.rect[0])),
      Math.min(...selected.map((a) => a.rect[1])),
      Math.max(...selected.map((a) => a.rect[2])),
      Math.max(...selected.map((a) => a.rect[3])),
    ]);
  return (
    <>
      {group && (
        <div
          className="ndv-selection-group"
          style={{ left: group.left, top: group.top, width: group.width, height: group.height }}
        />
      )}
      {selected.map((a) => {
        const box = pdfRectToPageSpace(page, scale, a.rect);
        const editable = canEdit(a, identity);
        // Other users' annotations keep the quick bar (comments, properties) without edits.
        const single = selected.length === 1 && !a.locked && a.id !== editingId;
        const markup =
          a.type === "highlight" ||
          a.type === "underline" ||
          a.type === "strikeout" ||
          a.type === "squiggly" ||
          a.type === "note" ||
          a.type === "caret";
        return (
          <div
            key={a.id}
            className="ndv-selection"
            data-locked={a.locked || undefined}
            style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
          >
            {single && <QuickBar annotation={a} editable={editable} />}
            {single &&
              editable &&
              a.type === "line" &&
              (["start", "end"] as const).map((h) => {
                const p = a[h];
                return (
                  <span
                    key={h}
                    data-handle={h}
                    className="ndv-handle"
                    style={{
                      left: (p.x - a.rect[0]) * scale,
                      top: (a.rect[3] - p.y) * scale,
                    }}
                    onPointerDown={(e) => onResizeStart(e, a, h)}
                  />
                );
              })}
            {single && editable && a.type === "freetext" && a.callout && (
              <span
                data-handle="tip"
                className="ndv-handle"
                style={{
                  left: (a.callout.tip.x - a.rect[0]) * scale,
                  top: (a.rect[3] - a.callout.tip.y) * scale,
                }}
                onPointerDown={(e) => onResizeStart(e, a, "tip")}
              />
            )}
            {single &&
              editable &&
              a.type !== "line" &&
              !markup &&
              BOX_HANDLES.map((h) => (
                <span
                  key={h}
                  data-handle={h}
                  className="ndv-handle"
                  onPointerDown={(e) => onResizeStart(e, a, h)}
                />
              ))}
          </div>
        );
      })}
    </>
  );
}

/** Inline editor for a free text annotation; grows the box while typing. */
export function FreeTextEditor({ page, scale }: { page: PageRef; scale: number }) {
  const { store, t } = useViewer();
  const doc = useViewerState(selectDoc);
  const editingId = useViewerState((s) => s.editingId);
  const annotation = doc?.annotations.find(
    (a): a is FreeTextAnnotation =>
      a.id === editingId && a.pageId === page.id && a.type === "freetext",
  );
  const ref = useRef<HTMLTextAreaElement>(null);
  const original = useRef<DocumentModel | null>(null);

  // Typing updates the document live (so nothing is lost if the editor unmounts
  // first) and the whole edit becomes one undo step when editing ends.
  useEffect(() => {
    if (!annotation) return;
    original.current = selectDoc(store.getState());
    ref.current?.focus();
    const id = annotation.id;
    return () => {
      const s = store.getState();
      const current = selectDoc(s);
      const edited = current?.annotations.find((a) => a.id === id);
      // An empty text box is never what the user wants to keep; a callout still points somewhere.
      if (current && edited?.type === "freetext" && !edited.callout && edited.text.trim() === "") {
        s.preview(deleteAnnotations(current, [id]));
      }
      if (original.current) s.commitPreview(original.current);
      original.current = null;
    };
    // Only when another annotation starts editing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [annotation?.id]);

  if (!annotation) return null;
  const box = pdfRectToPageSpace(page, scale, annotation.rect);

  const change = (text: string) => {
    const s = store.getState();
    const current = selectDoc(s);
    if (!current) return;
    const lines = Math.max(1, text.split("\n").length);
    const needed = lines * annotation.font.size * 1.2 + 8 + annotation.borderWidth * 2;
    const height = Math.max(annotation.rect[3] - annotation.rect[1], needed);
    s.preview(
      updateAnnotation(
        current,
        annotation.id,
        (a) => ({
          ...(a as FreeTextAnnotation),
          text,
          rect: [a.rect[0], a.rect[3] - height, a.rect[2], a.rect[3]],
        }),
        new Date().toISOString(),
      ),
    );
  };

  const finish = () => store.setState({ editingId: null });

  return (
    <textarea
      ref={ref}
      className="ndv-editor"
      value={annotation.text}
      aria-label={t("toolFreetext")}
      onChange={(e) => change(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) finish();
      }}
      style={{
        left: box.left,
        top: box.top,
        width: box.width,
        minHeight: box.height,
        font: cssFont({ ...annotation.font, size: annotation.font.size * scale }),
        color: annotation.textColor,
        textAlign: annotation.align,
        background: annotation.fillColor ?? "transparent",
        padding: (4 + annotation.borderWidth) * scale,
      }}
    />
  );
}

const QUICK_COLORS = ["#E44234", "#FFC233", "#22C55E", "#2563EB", "#7C3AED", "#1F2937"];

/** Small floating toolbar above a selected annotation: colour, comment, properties, delete. */
function QuickBar({ annotation: a, editable }: { annotation: Annotation; editable: boolean }) {
  const { store, t } = useViewer();
  const state = store.getState;
  const recolor = (color: string) =>
    state().commit((d) =>
      updateAnnotation(
        d,
        a.id,
        (x) => (x.type === "freetext" ? { ...x, textColor: color } : { ...x, color }),
        new Date().toISOString(),
      ),
    );
  const ref = useRef<HTMLDivElement>(null);
  // `.ndv-page` clips (overflow: hidden): keep the bar inside it, after every render (selection,
  // rect and zoom changes all re-render it). Centred above the selection unless that cuts it off.
  // offset* values are in the page space's own (unrotated) axes, so this holds on rotated pages.
  useLayoutEffect(() => {
    const bar = ref.current;
    const selection = bar?.parentElement;
    const space = selection?.offsetParent as HTMLElement | null | undefined;
    if (!bar || !selection || !space) return;
    const MARGIN = 4;
    const GAP = 10;
    const centred = selection.offsetLeft + (selection.offsetWidth - bar.offsetWidth) / 2;
    const x = Math.max(MARGIN, Math.min(space.offsetWidth - MARGIN - bar.offsetWidth, centred));
    const below = selection.offsetTop < bar.offsetHeight + GAP + MARGIN;
    bar.style.left = `${x - selection.offsetLeft}px`;
    bar.style.transform = "none";
    bar.style.top = below ? `calc(100% + ${GAP}px)` : "auto";
    bar.style.bottom = below ? "auto" : `calc(100% + ${GAP}px)`;
  });
  return (
    <div
      ref={ref}
      className="ndv-quickbar"
      role="toolbar"
      aria-label={t("style")}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {a.type !== "stamp" &&
        editable &&
        QUICK_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className="ndv-swatch"
            style={{ background: c }}
            aria-label={`${t("color")} ${c}`}
            data-tooltip={c}
            aria-pressed={(a.type === "freetext" ? a.textColor : a.color).toUpperCase() === c}
            onClick={() => recolor(c)}
          />
        ))}
      <IconButton
        label={t("comments")}
        icon={<MessageSquare size={15} />}
        onClick={() => state().openRightTab("comments")}
      />
      <IconButton
        label={t("style")}
        icon={<SlidersHorizontal size={15} />}
        onClick={() => state().openRightTab("style")}
      />
      <IconButton
        label={t("delete")}
        icon={<Trash2 size={15} />}
        disabled={!editable}
        onClick={() => {
          void commitDelete(store, (d) => deleteAnnotations(d, [a.id]), t("annotationDeleted"));
          state().select(null);
        }}
      />
    </div>
  );
}
