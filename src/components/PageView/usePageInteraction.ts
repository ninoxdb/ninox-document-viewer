import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  CLICK_BOX,
  createCallout,
  createCaret,
  createFreeText,
  createInk,
  createMark,
  createLine,
  createNote,
  createPoly,
  createShape,
  createStamp,
  createTextMarkup,
  createWidget,
  FIELD_SIZES,
  uniqueFieldName,
  type CreationContext,
} from "../../lib/annotations/create";
import {
  computeBounds,
  eraseStrokes,
  fitCallout,
  hitTest,
  moveCalloutBox,
  outerRect,
  resizeAnnotation,
  simplifyStroke,
  translateAnnotation,
} from "../../lib/annotations/ops";
import { canEdit } from "../../lib/annotations/ownership";
import { rectFromPoints, rectsIntersect, viewToPdf } from "../../lib/geometry";
import { addWithCaption, selectionUnits } from "../../lib/model/formDesign";
import { addAnnotations, deleteAnnotations, updateAnnotation } from "../../lib/model/mutations";
import type { Annotation, DocumentModel, PageRef, PdfRect, Point } from "../../lib/model/types";
import { mergeLineBoxes, rectsToQuadPoints } from "../../lib/textSelection";
import {
  fieldTypeOf,
  isDragTool,
  isFieldTool,
  isInkTool,
  isTextMarkupTool,
  type StyledTool,
} from "../../lib/tools";
import { selectDoc } from "../../state/store";
import { useViewer } from "../context";

/** Corner or edge of a selection box, in unrotated page orientation. */
export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "start" | "end" | "tip";

type Gesture =
  | { kind: "ink"; strokes: Point[][] }
  | { kind: "drag"; start: Point; current: Point }
  | { kind: "area"; start: Point; current: Point }
  | { kind: "box"; start: Point }
  | { kind: "text"; anchor: Range }
  | {
      kind: "move";
      original: DocumentModel;
      ids: string[];
      start: Point;
      moved: boolean;
      /** A plain click on a member of a group selects only it, unless it turns into a drag. */
      collapseTo: string | null;
    }
  | { kind: "resize"; original: DocumentModel; id: string; handle: Handle; base: Annotation }
  | { kind: "erase"; original: DocumentModel }
  | { kind: "pan"; x: number; y: number; scroller: HTMLElement };

/** In-progress drawing shown before it becomes an annotation. */
export type Draft =
  | { kind: "annotation"; annotation: Annotation }
  | { kind: "rect"; rect: PdfRect }
  | { kind: "poly"; vertices: Point[]; cursor: Point | null; closed: boolean }
  | { kind: "ghost"; rect: PdfRect }
  | { kind: "eraser"; at: Point; radius: number };

const now = () => new Date().toISOString();

function caretRange(x: number, y: number): Range | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  if (doc.caretPositionFromPoint) {
    const pos = doc.caretPositionFromPoint(x, y);
    if (!pos) return null;
    const range = document.createRange();
    range.setStart(pos.offsetNode, pos.offset);
    return range;
  }
  return doc.caretRangeFromPoint?.(x, y) ?? null;
}

/**
 * Whether a client point is inside a text-layer glyph (AP1.1). The text layer covers the whole
 * page, so only a glyph's own rectangle counts as "on text".
 */
function onGlyph(x: number, y: number): boolean {
  const span = document.elementFromPoint?.(x, y)?.closest(".textLayer span");
  if (!span) return false;
  const r = span.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/** Client distance within which Insert text snaps to a character boundary (AP3.1). */
const SNAP_DISTANCE = 20;

/**
 * Pointer handling for one page: drawing tools, selection, moving, resizing,
 * erasing, text markup, placing stamps and form fields, and panning.
 *
 * @param pageRef - The page element (rotated view box).
 * @param page - Page model.
 * @param scale - Current zoom.
 * @returns Draft to render and handlers to attach.
 */
export function usePageInteraction(
  pageRef: RefObject<HTMLDivElement | null>,
  page: PageRef,
  scale: number,
) {
  const { store, runtime, locale } = useViewer();
  const gesture = useRef<Gesture | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  const toPdf = useCallback(
    (clientX: number, clientY: number): Point => {
      const r = pageRef.current!.getBoundingClientRect();
      return viewToPdf(page, scale, { x: clientX - r.left, y: clientY - r.top });
    },
    [page, scale, pageRef],
  );

  const context = useCallback((): CreationContext => {
    const { settings, identity } = store.getState();
    return {
      pageId: page.id,
      author: settings.author,
      authorId: identity.authorId,
      now: now(),
    };
  }, [store, page.id]);

  const styleOf = (tool: StyledTool) => store.getState().settings.toolStyles[tool];

  const finishTool = useCallback(() => {
    const s = store.getState();
    if (!s.toolLocked) s.setTool("select");
  }, [store]);

  const add = useCallback(
    (annotation: Annotation, edit = false) => {
      const s = store.getState();
      runtime.ownItemIds.add(annotation.id);
      s.commit((doc) => addAnnotations(doc, [annotation]));
      finishTool();
      store.setState({
        selection: { kind: "annotation", ids: [annotation.id] },
        editingId: edit ? annotation.id : null,
      });
    },
    [store, runtime, finishTool],
  );

  const finishPoly = () => {
    if (draft?.kind !== "poly") return;
    const tool = store.getState().tool;
    const vertices = draft.vertices;
    setDraft(null);
    if (vertices.length < 2 || (tool !== "polygon" && tool !== "polyline")) return;
    add(createPoly(context(), tool, styleOf(tool), vertices));
  };

  // Polygon tools finish with Enter / cancel with Escape.
  useEffect(() => {
    if (draft?.kind !== "poly") return;
    // Tells the viewer's Escape handler that this draft takes the key.
    runtime.setPolyDraft(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDraft(null);
      if (e.key === "Enter") {
        // Otherwise Enter also activates the focused toolbar button (the polygon tool), which
        // switches back to "Select" and drops the new shape's selection.
        e.preventDefault();
        finishPoly();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      runtime.setPolyDraft(false);
      window.removeEventListener("keydown", onKey);
    };
  });

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const target = e.target as HTMLElement;
    if (
      target.closest("input, textarea, select, button, a, [data-handle], .ndv-widget, .ndv-editor")
    )
      return;
    const s = store.getState();
    const doc = selectDoc(s);
    if (!doc) return;
    const p = toPdf(e.clientX, e.clientY);
    const tool = s.tool;
    const capture = () => {
      e.preventDefault();
      pageRef.current?.setPointerCapture(e.pointerId);
    };

    if (s.pending) {
      capture();
      const pending = s.pending;
      const stamp = createStamp(
        context(),
        pending.appearance,
        p,
        pending.width,
        pending.height,
        pending.isSignature,
      );
      store.setState({ pending: null });
      add(pending.signingLine ? { ...stamp, signingLine: pending.signingLine } : stamp);
      setDraft(null);
      return;
    }

    if (tool === "pan") {
      const scroller = pageRef.current?.closest<HTMLElement>(".ndv-scroller");
      if (!scroller) return;
      capture();
      gesture.current = { kind: "pan", x: e.clientX, y: e.clientY, scroller };
      return;
    }

    if (tool === "select") {
      const hits = doc.annotations.filter(
        (a) => a.pageId === page.id && hitTest(a, p, 4 / scale) && s.settings.showAnnotations,
      );
      const hit = hits[hits.length - 1];
      if (!hit) {
        if (s.selection) s.select(null);
        // AP1.1: a drag from an empty spot draws a selection box; one on text selects text.
        if (!s.readOnly && !onGlyph(e.clientX, e.clientY)) {
          capture();
          gesture.current = { kind: "box", start: p };
        }
        return;
      }
      capture();
      const current = s.selection?.kind === "annotation" ? s.selection.ids : [];
      const member = current.includes(hit.id);
      // AP1.2: Shift adds or removes, Ctrl/Cmd toggles; both do the same here.
      if ((e.shiftKey || e.ctrlKey || e.metaKey) && member) {
        const rest = current.filter((id) => id !== hit.id);
        s.select(rest.length > 0 ? { kind: "annotation", ids: rest } : null);
        return;
      }
      const ids =
        e.shiftKey || e.ctrlKey || e.metaKey ? [...current, hit.id] : member ? current : [hit.id];
      s.select({ kind: "annotation", ids });
      if (hit.type === "note" || hit.type === "caret") s.openRightTab("comments");
      const movable = doc.annotations
        .filter((a) => ids.includes(a.id) && canEdit(a, s.identity))
        .map((a) => a.id);
      gesture.current = {
        kind: "move",
        original: doc,
        ids: movable,
        start: p,
        moved: false,
        collapseTo: member && ids.length > 1 ? hit.id : null,
      };
      return;
    }

    if (isTextMarkupTool(tool)) {
      const start = caretRange(e.clientX, e.clientY);
      const inText =
        start && pageRef.current?.querySelector(".textLayer")?.contains(start.startContainer);
      capture();
      if (start && inText) {
        window.getSelection()?.removeAllRanges();
        gesture.current = { kind: "text", anchor: start };
      } else {
        gesture.current = { kind: "area", start: p, current: p };
      }
      return;
    }

    capture();
    if (isInkTool(tool)) {
      gesture.current = { kind: "ink", strokes: [[p]] };
      setDraft({ kind: "annotation", annotation: createInk(context(), styleOf(tool), [[p]]) });
    } else if (tool === "eraser") {
      gesture.current = { kind: "erase", original: doc };
      erase(p);
    } else if (isDragTool(tool) || isFieldTool(tool)) {
      gesture.current = { kind: "drag", start: p, current: p };
    } else if (tool === "polygon" || tool === "polyline") {
      const vertices = draft?.kind === "poly" ? [...draft.vertices, p] : [p];
      if (e.detail >= 2 && draft?.kind === "poly") {
        finishPoly();
        return;
      }
      setDraft({ kind: "poly", vertices, cursor: p, closed: tool === "polygon" });
    } else if (tool === "note") {
      const note = createNote(context(), styleOf("note"), p, "");
      add(note);
      s.openRightTab("comments");
    } else if (tool === "insertText") {
      const at = snappedCaret(e.clientX, e.clientY);
      const half = 8;
      add(
        createCaret(
          context(),
          styleOf("insertText"),
          at?.x ?? p.x,
          at?.bottom ?? p.y - half,
          at?.top ?? p.y + half,
        ),
      );
      s.openRightTab("comments");
    } else if (tool === "check" || tool === "cross") {
      add(createMark(context(), tool, styleOf(tool), p));
    } else if (tool === "date") {
      // AP4.3: numeric day, month and four-digit year in the viewer language.
      const date = new Intl.DateTimeFormat(locale, {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(new Date());
      const { height } = CLICK_BOX;
      add(createFreeText(context(), styleOf("date"), [p.x, p.y - height, p.x + 100, p.y], date));
    }
  };

  /**
   * The nearest character boundary of this page's text layer as a caret line (PDF units), or null
   * when there is no text or it is more than {@link SNAP_DISTANCE} client pixels away (AP3.1).
   */
  const snappedCaret = (x: number, y: number) => {
    const range = caretRange(x, y);
    if (!range || !pageRef.current?.querySelector(".textLayer")?.contains(range.startContainer))
      return null;
    const r = range.getBoundingClientRect();
    const dx = Math.max(r.left - x, 0, x - r.right);
    const dy = Math.max(r.top - y, 0, y - r.bottom);
    if (Math.hypot(dx, dy) > SNAP_DISTANCE || r.bottom <= r.top) return null;
    const bottomLeft = toPdf(r.left, r.bottom);
    const top = toPdf(r.left, r.top);
    return {
      x: bottomLeft.x,
      bottom: Math.min(bottomLeft.y, top.y),
      top: Math.max(bottomLeft.y, top.y),
    };
  };

  const erase = (p: Point) => {
    const s = store.getState();
    const doc = selectDoc(s);
    if (!doc) return;
    const radius = 8 / scale;
    let next = doc;
    for (const a of doc.annotations) {
      if (a.pageId !== page.id || a.type !== "ink" || !canEdit(a, s.identity)) continue;
      if (!hitTest(a, p, radius)) continue;
      const strokes = eraseStrokes(a.strokes, p, radius + a.strokeWidth / 2);
      next =
        strokes.length === 0
          ? deleteAnnotations(next, [a.id])
          : updateAnnotation(
              next,
              a.id,
              (old) => {
                const updated = { ...old, strokes } as Annotation;
                return { ...updated, rect: computeBounds(updated) };
              },
              now(),
            );
    }
    if (next !== doc) s.preview(next);
    setDraft({ kind: "eraser", at: p, radius });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = store.getState();
    const g = gesture.current;
    const p = toPdf(e.clientX, e.clientY);
    if (!g) {
      if (s.pending) {
        const { width, height } = s.pending;
        setDraft({
          kind: "ghost",
          rect: [p.x - width / 2, p.y - height / 2, p.x + width / 2, p.y + height / 2],
        });
      } else if (draft?.kind === "poly") {
        setDraft({ ...draft, cursor: p });
      } else if (s.tool === "eraser") {
        setDraft({ kind: "eraser", at: p, radius: 8 / scale });
      }
      return;
    }
    switch (g.kind) {
      case "pan":
        g.scroller.scrollBy(g.x - e.clientX, g.y - e.clientY);
        g.x = e.clientX;
        g.y = e.clientY;
        break;
      case "ink": {
        const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
        const stroke = g.strokes[g.strokes.length - 1];
        for (const ev of events) stroke.push(toPdf(ev.clientX, ev.clientY));
        const tool = s.tool as StyledTool;
        setDraft({
          kind: "annotation",
          annotation: createInk(context(), styleOf(tool), g.strokes),
        });
        break;
      }
      case "drag":
        g.current = p;
        setDraft(dragDraft(g.start, p, e.shiftKey));
        break;
      case "area":
        g.current = p;
        setDraft({ kind: "rect", rect: rectFromPoints(g.start, p) });
        break;
      case "box":
        setDraft({ kind: "rect", rect: rectFromPoints(g.start, p) });
        break;
      case "text": {
        const focus = caretRange(e.clientX, e.clientY);
        if (!focus) break;
        const range = document.createRange();
        const forward = g.anchor.compareBoundaryPoints(Range.START_TO_START, focus) <= 0;
        const [a, b] = forward ? [g.anchor, focus] : [focus, g.anchor];
        range.setStart(a.startContainer, a.startOffset);
        range.setEnd(b.startContainer, b.startOffset);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        break;
      }
      case "move": {
        const dx = p.x - g.start.x;
        const dy = p.y - g.start.y;
        if (!g.moved && Math.hypot(dx, dy) * scale < 3) break;
        g.moved = true;
        let next = g.original;
        // AP2.3: dragging a single callout moves its box and knee; the tip stays.
        const move = (a: Annotation) =>
          g.ids.length === 1 && a.type === "freetext" && a.callout
            ? moveCalloutBox(a, dx, dy)
            : translateAnnotation(a, dx, dy);
        for (const id of g.ids) next = updateAnnotation(next, id, move, now());
        s.preview(next);
        break;
      }
      case "resize": {
        s.preview(
          updateAnnotation(
            g.original,
            g.id,
            () => resizeTo(g.base, g.handle, p, e.shiftKey),
            now(),
          ),
        );
        break;
      }
      case "erase":
        erase(p);
        break;
    }
  };

  const dragDraft = (start: Point, end: Point, constrain: boolean): Draft => {
    const tool = store.getState().tool;
    if (tool === "line" || tool === "arrow") {
      let target = end;
      if (constrain) {
        // Snap to multiples of 45°.
        const angle =
          Math.round(Math.atan2(end.y - start.y, end.x - start.x) / (Math.PI / 4)) * (Math.PI / 4);
        const length = Math.hypot(end.x - start.x, end.y - start.y);
        target = { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length };
      }
      return {
        kind: "annotation",
        annotation: createLine(context(), styleOf(tool), start, target, tool === "arrow"),
      };
    }
    let rect = rectFromPoints(start, end);
    if (constrain) {
      const size = Math.max(rect[2] - rect[0], rect[3] - rect[1]);
      rect = [rect[0], rect[1], rect[0] + size, rect[1] + size];
    }
    if (tool === "square" || tool === "circle") {
      return { kind: "annotation", annotation: createShape(context(), tool, styleOf(tool), rect) };
    }
    if (tool === "callout") {
      return {
        kind: "annotation",
        annotation: createCallout(context(), styleOf("callout"), start, end),
      };
    }
    return { kind: "rect", rect };
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    const s = store.getState();
    const tool = s.tool;
    const p = toPdf(e.clientX, e.clientY);
    switch (g.kind) {
      case "ink": {
        setDraft(null);
        const stroke = simplifyStroke(g.strokes[0], 0.6 / scale);
        if (!isInkTool(tool)) break;
        add(createInk(context(), styleOf(tool), [stroke]));
        store.setState({ selection: null });
        break;
      }
      case "drag": {
        setDraft(null);
        const tiny = Math.hypot(p.x - g.start.x, p.y - g.start.y) * scale < 4;
        if (isFieldTool(tool)) {
          placeField(tiny ? null : rectFromPoints(g.start, p), g.start);
        } else if (tool === "freetext") {
          const rect: PdfRect = tiny
            ? [g.start.x, g.start.y - CLICK_BOX.height, g.start.x + CLICK_BOX.width, g.start.y]
            : rectFromPoints(g.start, p);
          add(createFreeText(context(), styleOf("freetext"), rect, ""), true);
        } else if (tool === "callout") {
          add(createCallout(context(), styleOf("callout"), g.start, tiny ? null : p), true);
        } else if (!tiny) {
          const d = dragDraft(g.start, p, e.shiftKey);
          if (d.kind === "annotation") add(d.annotation);
        }
        break;
      }
      case "area": {
        setDraft(null);
        if (!isTextMarkupTool(tool)) break;
        const rect = rectFromPoints(g.start, p);
        if ((rect[2] - rect[0]) * scale < 4 || (rect[3] - rect[1]) * scale < 4) break;
        addMarkup(tool, [rect], "");
        break;
      }
      case "box": {
        setDraft(null);
        const rect = rectFromPoints(g.start, p);
        if (Math.max(rect[2] - rect[0], rect[3] - rect[1]) * scale < 4) break;
        const doc = selectDoc(s);
        if (s.formDesign && doc) {
          // FD6: in design mode the box selects fields; a caption selects its box.
          const hits = doc.fields
            .filter((w) => w.pageId === page.id && rectsIntersect(w.rect, rect))
            .map((w) => w.id);
          const units = selectionUnits(doc.fields, hits);
          s.select(units.length > 0 ? { kind: "widget", ids: units } : null);
          break;
        }
        // Hidden annotations cannot be selected (same rule as the click hit test).
        const ids = (s.settings.showAnnotations ? (doc?.annotations ?? []) : [])
          .filter((a) => a.pageId === page.id && rectsIntersect(outerRect(a), rect))
          .map((a) => a.id);
        s.select(ids.length > 0 ? { kind: "annotation", ids } : null);
        break;
      }
      case "text": {
        if (isTextMarkupTool(tool)) createMarkupFromSelection(tool);
        break;
      }
      case "move":
        if (g.moved) s.commitPreview(g.original);
        else if (g.collapseTo) s.select({ kind: "annotation", ids: [g.collapseTo] });
        break;
      case "resize":
        s.commitPreview(g.original);
        break;
      case "erase":
        s.commitPreview(g.original);
        break;
      case "pan":
        break;
    }
  };

  /** Text markup over `rects`, or for Replace text one caret holding the struck-out quads (AP3.3). */
  const addMarkup = (
    tool: "highlight" | "underline" | "strikeout" | "squiggly" | "replaceText",
    rects: PdfRect[],
    text: string,
  ) => {
    const quadPoints = rectsToQuadPoints(rects);
    if (tool !== "replaceText") {
      add(createTextMarkup(context(), tool, styleOf(tool), quadPoints, text));
      return;
    }
    const [, bottom, right, top] = rects[rects.length - 1];
    add(createCaret(context(), styleOf("replaceText"), right, bottom, top, quadPoints));
    store.getState().openRightTab("comments");
  };

  const createMarkupFromSelection = (
    tool: "highlight" | "underline" | "strikeout" | "squiggly" | "replaceText",
  ) => {
    const selection = window.getSelection();
    const pageEl = pageRef.current;
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed || !pageEl) return;
    const range = selection.getRangeAt(0);
    const text = selection.toString();
    const pageBox = pageEl.getBoundingClientRect();
    // DOMRect fields are prototype getters, so copy them explicitly before merging.
    const boxes = Array.from(range.getClientRects(), (r) => ({
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
    })).filter(
      (r) =>
        r.left < pageBox.right &&
        r.right > pageBox.left &&
        r.top < pageBox.bottom &&
        r.bottom > pageBox.top,
    );
    const lines = mergeLineBoxes(boxes);
    selection.removeAllRanges();
    if (lines.length === 0) return;
    const rects = lines.map((l) => {
      const a = toPdf(l.left, l.top);
      const b = toPdf(l.right, l.bottom);
      return rectFromPoints(a, b);
    });
    addMarkup(tool, rects, text.trim());
  };

  const placeField = (rect: PdfRect | null, at: Point) => {
    const s = store.getState();
    const doc = selectDoc(s);
    if (!doc || !isFieldTool(s.tool)) return;
    const type = fieldTypeOf(s.tool);
    if (type === "radio") {
      // FD5: the options dialog creates the group; it finishes the tool.
      const [x, , , y] = rect ?? [at.x, 0, 0, at.y];
      store.setState({ radioAt: { pageId: page.id, x, y }, dialog: "radioOptions" });
      return;
    }
    const size = FIELD_SIZES[type];
    const box: PdfRect = rect ?? [at.x, at.y - size.height, at.x + size.width, at.y];
    const taken = new Set(doc.fields.map((w) => w.name));
    const prefixes = {
      text: "Text",
      checkbox: "Check Box",
      listbox: "List Box",
      combobox: "Combo Box",
      signature: "Signature",
      label: "Label",
    } as const;
    const widget = createWidget(page.id, type, box, uniqueFieldName(prefixes[type], taken));
    // FD4: a new check box comes with the caption "Option", in the same undo step.
    s.commit((d) => addWithCaption(d, widget, type === "checkbox" ? "Option" : ""));
    finishTool();
    store.setState({ selection: { kind: "widget", ids: [widget.id] }, formDesign: true });
    s.openRightTab("form");
    // FD3: the Form panel focuses the Text input of a label placed just now.
    if (type === "label") store.setState({ editingId: widget.id });
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const s = store.getState();
    if (s.tool !== "select") return;
    const doc = selectDoc(s);
    if (!doc) return;
    const p = toPdf(e.clientX, e.clientY);
    const hit = [...doc.annotations]
      .reverse()
      .find((a) => a.pageId === page.id && hitTest(a, p, 4 / scale));
    if (hit?.type === "freetext" && canEdit(hit, s.identity)) store.setState({ editingId: hit.id });
    else if (hit) s.openRightTab("comments");
  };

  const onPointerLeave = () => {
    if (!gesture.current && (draft?.kind === "ghost" || draft?.kind === "eraser")) setDraft(null);
  };

  /** Starts resizing the given annotation from a selection handle. */
  const startResize = (e: React.PointerEvent, annotation: Annotation, handle: Handle) => {
    const s = store.getState();
    const doc = selectDoc(s);
    if (!doc || !canEdit(annotation, s.identity)) return;
    e.stopPropagation();
    e.preventDefault();
    pageRef.current?.setPointerCapture(e.pointerId);
    gesture.current = {
      kind: "resize",
      original: doc,
      id: annotation.id,
      handle,
      base: annotation,
    };
  };

  return {
    draft,
    startResize,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: onPointerUp,
      onDoubleClick,
      onPointerLeave,
    },
  };
}

/**
 * Computes the annotation after dragging a selection handle to `p`.
 * Stamps keep their aspect ratio; Shift keeps it for everything else.
 */
function resizeTo(a: Annotation, handle: Handle, p: Point, keepAspect: boolean): Annotation {
  if (a.type === "line" && (handle === "start" || handle === "end")) {
    const line = { ...a, [handle]: p };
    return { ...line, rect: computeBounds(line) };
  }
  if (handle === "tip") {
    // shortcut: knee and line end stay on their box side when the tip crosses over, upgrade if users find it odd.
    return a.type === "freetext" && a.callout
      ? fitCallout({ ...a, callout: { ...a.callout, tip: p } })
      : a;
  }
  let [x1, y1, x2, y2] = a.rect;
  if (handle.includes("w")) x1 = p.x;
  if (handle.includes("e")) x2 = p.x;
  if (handle.includes("n")) y2 = p.y;
  if (handle.includes("s")) y1 = p.y;
  const min = 4;
  if (x2 - x1 < min) {
    if (handle.includes("w")) x1 = x2 - min;
    else x2 = x1 + min;
  }
  if (y2 - y1 < min) {
    if (handle.includes("s")) y1 = y2 - min;
    else y2 = y1 + min;
  }
  const corner = handle.length === 2;
  if ((keepAspect || a.type === "stamp") && corner) {
    const ratio = (a.rect[2] - a.rect[0]) / (a.rect[3] - a.rect[1] || 1);
    const width = x2 - x1;
    const height = width / ratio;
    if (handle.includes("s")) y1 = y2 - height;
    else y2 = y1 + height;
  }
  return resizeAnnotation(a, [x1, y1, x2, y2]);
}
