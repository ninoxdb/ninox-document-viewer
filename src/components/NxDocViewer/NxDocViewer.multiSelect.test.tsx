/**
 * spec AP1 (G1): multi-selection with the Select tool.
 * - Box: a drag that starts off annotations and off text-layer glyphs (`elementFromPoint` +
 *   `.closest('.textLayer span')` + bounding-rect containment) draws a box; on release every
 *   annotation of that page whose bounds intersect it is selected, never form widgets. A drag that
 *   starts on a glyph keeps native text selection.
 * - Shift+click removes a selected annotation, Ctrl/Cmd+click toggles, a plain click selects one.
 * - Ctrl/Cmd+A selects every annotation of the current page (not from a text field).
 * - Group actions: move (drag, arrows), delete (locked skipped), Properties (shared properties
 *   only, "mixed", applies to all), lock, Bring to front; each one undo step. No resize handles.
 * - Copy/cut/paste: in-memory clipboard per tab (survives a remount), Ctrl+C/X only with a
 *   collapsed text selection; paste on the current page, +10 pt on the source page, clamped, new
 *   ids/author/time, no replies/status/lock/sourceId/pdfExtras/flatten; signatures and foreign
 *   annotations neither copied nor cut, with toasts; locked ones copied by cut but not deleted.
 * - Read-only: no box, no paste. Keyboard shortcuts dialog lists the new keys.
 *
 * jsdom has no layout: at zoom 1 a page's client point (x, y) is PDF point (x, 800 - y).
 */
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildForeignAnnotationPdf, FOREIGN_NM } from "../../../tests/fixtures/dataSafetyPdfs";
import { makeAnnotation, makeInk, makeSquare, makeWidget } from "../../../tests/fixtures/factories";
import { addAnnotations, addWidget } from "../../lib/model/mutations";
import type { Annotation, Point, StampAnnotation } from "../../lib/model/types";
import {
  flush,
  makePdf,
  openDialog,
  press,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";

const PAGE_HEIGHT = 800;
const USER = { author: "Paula Paste", authorId: "u-paula" };

const pageEl = (index = 0) => {
  const el = document.querySelectorAll<HTMLElement>(".nxdv-page")[index];
  if (!el) throw new Error(`No page ${index}`);
  return el;
};
const client = (p: Point) => ({ clientX: p.x, clientY: PAGE_HEIGHT - p.y });

/** Text-layer glyph the mocked `elementFromPoint` reports, with the client rect given. */
function glyph(rect: { left: number; top: number; right: number; bottom: number }, page = 0) {
  const layer =
    pageEl(page).querySelector<HTMLElement>(".textLayer") ??
    pageEl(page).appendChild(
      Object.assign(document.createElement("div"), { className: "textLayer" }),
    );
  const span = document.createElement("span");
  span.textContent = "Lorem ipsum";
  span.getBoundingClientRect = () =>
    ({
      ...rect,
      x: rect.left,
      y: rect.top,
      width: rect.right - rect.left,
      height: rect.bottom - rect.top,
      toJSON: () => rect,
    }) as DOMRect;
  layer.appendChild(span);
  return span;
}

/** `document.elementFromPoint` (missing in jsdom) answering with `at(x, y)`. */
function mockElementFromPoint(at: (x: number, y: number) => Element | null) {
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    writable: true,
    value: vi.fn(at),
  });
}

async function pointer(page: number, from: Point, to: Point, init: Partial<PointerEventInit> = {}) {
  const el = pageEl(page);
  fireEvent.pointerDown(el, { button: 0, pointerId: 1, detail: 1, ...client(from), ...init });
  if (from.x !== to.x || from.y !== to.y) {
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    fireEvent.pointerMove(el, { button: 0, pointerId: 1, ...client(mid), ...init });
    fireEvent.pointerMove(el, { button: 0, pointerId: 1, ...client(to), ...init });
  }
  fireEvent.pointerUp(el, { button: 0, pointerId: 1, ...client(to), ...init });
  await flush(0);
}
const drag = (page: number, from: Point, to: Point, init: Partial<PointerEventInit> = {}) =>
  pointer(page, from, to, init);
const click = (page: number, at: Point, init: Partial<PointerEventInit> = {}) =>
  pointer(page, at, at, init);

async function open(props: Parameters<typeof renderViewer>[0] = {}) {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(2), name: "doc.pdf" },
    ...USER,
    ...props,
  });
  act(() => viewer.store.getState().setZoom(1));
  await flush();
  return viewer;
}

const pageId = (viewer: RenderedViewer, index: number) => viewer.doc()!.pages[index].id;
const byId = (viewer: RenderedViewer, id: string) =>
  viewer.doc()!.annotations.find((a) => a.id === id);
const selected = (viewer: RenderedViewer) =>
  [...(viewer.store.getState().selection?.ids ?? [])].sort();
const ids = (viewer: RenderedViewer) => viewer.doc()!.annotations.map((a) => a.id);

function seed(viewer: RenderedViewer, annotations: Annotation[]) {
  act(() => viewer.store.getState().commit((d) => addAnnotations(d, annotations)));
}
function select(viewer: RenderedViewer, ...list: string[]) {
  act(() => viewer.store.getState().select({ kind: "annotation", ids: list }));
}

/** s1, s2 top row and s3 bottom-left on page 1; s4 on page 2 at s1's position. */
async function openWithSquares(props: Parameters<typeof renderViewer>[0] = {}) {
  const viewer = await open(props);
  const p0 = pageId(viewer, 0);
  seed(viewer, [
    makeSquare({
      id: "s1",
      pageId: p0,
      rect: [100, 600, 200, 700],
      color: "#FF0000",
      strokeWidth: 2,
    }),
    makeSquare({
      id: "s2",
      pageId: p0,
      rect: [300, 600, 400, 700],
      color: "#0000FF",
      strokeWidth: 4,
    }),
    makeSquare({ id: "s3", pageId: p0, rect: [100, 100, 200, 200] }),
    makeSquare({ id: "s4", pageId: pageId(viewer, 1), rect: [100, 600, 200, 700] }),
  ]);
  act(() =>
    viewer.store
      .getState()
      .commit((d) =>
        addWidget(d, makeWidget({ id: "w1", pageId: p0, rect: [220, 640, 280, 660] })),
      ),
  );
  await flush();
  return viewer;
}

function signature(id: string, pid: string): StampAnnotation {
  return makeAnnotation<StampAnnotation>({
    type: "stamp",
    id,
    pageId: pid,
    rect: [400, 300, 500, 340],
    isSignature: true,
    rotation: 0,
    appearance: {
      kind: "ink",
      strokes: [
        [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
      ],
      color: "#000000",
      strokeWidth: 1,
      aspectRatio: 2.5,
    },
  });
}

const toastTexts = (viewer: RenderedViewer) => viewer.store.getState().toasts.map((t) => t.message);
const copy = () => press("c", { ctrlKey: true });
const cut = () => press("x", { ctrlKey: true });
const paste = async () => {
  press("v", { ctrlKey: true });
  await flush();
};

beforeEach(() => {
  // Default: nothing under the pointer is a text-layer glyph.
  mockElementFromPoint(() => pageEl(0));
});

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
  vi.restoreAllMocks();
});

describe("AP1 multi-selection", { timeout: 30000 }, () => {
  describe("box selection (AP1.1)", () => {
    it("selects the annotations of the drag's page whose bounds intersect the box, not widgets", async () => {
      const viewer = await openWithSquares();

      await drag(0, { x: 50, y: 750 }, { x: 320, y: 650 });

      expect(viewer.store.getState().selection?.kind).toBe("annotation");
      expect(selected(viewer)).toEqual(["s1", "s2"]);
    });

    it("draws the box when elementFromPoint hits a text span whose rect does not contain the point", async () => {
      const viewer = await openWithSquares();
      const span = glyph({ left: 500, top: 500, right: 560, bottom: 515 });
      mockElementFromPoint(() => span);

      await drag(0, { x: 50, y: 750 }, { x: 450, y: 550 });

      expect(selected(viewer)).toEqual(["s1", "s2"]);
    });

    it("keeps native text selection when the drag starts on a glyph (no box, nothing selected)", async () => {
      const viewer = await openWithSquares();
      // Glyph under the start point (client 40..80 × 40..60 contains client (50, 50)).
      const span = glyph({ left: 40, top: 40, right: 80, bottom: 60 });
      mockElementFromPoint((x, y) => (x >= 40 && x <= 80 && y >= 40 && y <= 60 ? span : pageEl(0)));
      const capture = vi.spyOn(pageEl(0), "setPointerCapture");

      await drag(0, { x: 50, y: 750 }, { x: 450, y: 550 });

      expect(viewer.store.getState().selection).toBeNull();
      expect(capture).not.toHaveBeenCalled();
    });

    it("a plain click on an empty spot still deselects", async () => {
      const viewer = await openWithSquares();
      select(viewer, "s1", "s2");

      await click(0, { x: 50, y: 750 });

      expect(viewer.store.getState().selection).toBeNull();
    });
  });

  describe("adding and removing with the mouse (AP1.2)", () => {
    it("Shift+click on a selected annotation removes it from the selection", async () => {
      const viewer = await openWithSquares();
      select(viewer, "s1", "s2");

      await click(0, { x: 150, y: 650 }, { shiftKey: true });

      expect(selected(viewer)).toEqual(["s2"]);
    });

    it("Shift+click on an unselected annotation adds it (guard: today's behaviour)", async () => {
      const viewer = await openWithSquares();
      select(viewer, "s1");

      await click(0, { x: 350, y: 650 }, { shiftKey: true });

      expect(selected(viewer)).toEqual(["s1", "s2"]);
    });

    it.each([["ctrlKey"], ["metaKey"]] as const)("%s+click toggles an annotation", async (key) => {
      const viewer = await openWithSquares();
      select(viewer, "s1");

      await click(0, { x: 150, y: 150 }, { [key]: true });
      expect(selected(viewer)).toEqual(["s1", "s3"]);

      await click(0, { x: 150, y: 150 }, { [key]: true });
      expect(selected(viewer)).toEqual(["s1"]);
    });

    it("a plain click on a member of a group selects only that annotation", async () => {
      const viewer = await openWithSquares();
      select(viewer, "s1", "s2");

      await click(0, { x: 150, y: 650 });

      expect(selected(viewer)).toEqual(["s1"]);
    });
  });

  describe("Ctrl/Cmd+A (AP1.3)", () => {
    it.each([["ctrlKey"], ["metaKey"]] as const)(
      "%s+A selects every annotation of the current page",
      async (key) => {
        const viewer = await openWithSquares();

        press("a", { [key]: true });
        await flush(0);

        expect(selected(viewer)).toEqual(["s1", "s2", "s3"]);
      },
    );

    it("selects the annotations of the page that is current", async () => {
      const viewer = await openWithSquares();
      act(() => viewer.store.setState({ currentPage: 1 }));

      press("a", { ctrlKey: true });
      await flush(0);

      expect(selected(viewer)).toEqual(["s4"]);
    });

    it("leaves Ctrl+A to the browser on a page without annotations (review r1)", async () => {
      await open();

      const notPrevented = fireEvent.keyDown(document.activeElement ?? document.body, {
        key: "a",
        ctrlKey: true,
      });

      expect(notPrevented).toBe(true);
    });

    it("selects nothing while annotations are hidden (review r1)", async () => {
      const viewer = await openWithSquares();
      act(() => viewer.store.getState().updateSettings({ showAnnotations: false }));

      press("a", { ctrlKey: true });
      await drag(0, { x: 50, y: 750 }, { x: 320, y: 650 });

      expect(viewer.store.getState().selection).toBeNull();
    });

    it("does nothing from a text field", async () => {
      const viewer = await openWithSquares();
      const input = document.createElement("input");
      document.querySelector(".nxdv")!.appendChild(input);
      input.focus();

      fireEvent.keyDown(input, { key: "a", ctrlKey: true });
      await flush(0);

      expect(viewer.store.getState().selection).toBeNull();
    });
  });

  describe("actions on a selection of more than one (AP1.4, AP1.5)", () => {
    it("dragging a selected annotation moves the whole group, one undo step", async () => {
      const viewer = await openWithSquares();
      select(viewer, "s1", "s2");

      await drag(0, { x: 150, y: 650 }, { x: 170, y: 640 });

      expect(byId(viewer, "s1")!.rect).toEqual([120, 590, 220, 690]);
      expect(byId(viewer, "s2")!.rect).toEqual([320, 590, 420, 690]);
      expect(selected(viewer)).toEqual(["s1", "s2"]);
      act(() => viewer.store.getState().undo());
      expect(byId(viewer, "s1")!.rect).toEqual([100, 600, 200, 700]);
      expect(byId(viewer, "s2")!.rect).toEqual([300, 600, 400, 700]);
    });

    it("arrow keys move the group (Shift: larger steps) and skip locked ones, one undo step each", async () => {
      const viewer = await openWithSquares();
      act(() =>
        viewer.store.getState().commit((d) => ({
          ...d,
          annotations: d.annotations.map((a) => (a.id === "s3" ? { ...a, locked: true } : a)),
        })),
      );
      select(viewer, "s1", "s2", "s3");

      press("ArrowRight", { shiftKey: true });
      await flush(0);

      expect(byId(viewer, "s1")!.rect[0]).toBe(110);
      expect(byId(viewer, "s2")!.rect[0]).toBe(310);
      expect(byId(viewer, "s3")!.rect[0]).toBe(100);
      act(() => viewer.store.getState().undo());
      expect(byId(viewer, "s1")!.rect[0]).toBe(100);
      expect(byId(viewer, "s2")!.rect[0]).toBe(300);
    });

    it("Delete removes the selected annotations except locked ones, one undo step", async () => {
      const viewer = await openWithSquares();
      act(() =>
        viewer.store.getState().commit((d) => ({
          ...d,
          annotations: d.annotations.map((a) => (a.id === "s2" ? { ...a, locked: true } : a)),
        })),
      );
      select(viewer, "s1", "s2", "s3");

      press("Delete");
      await flush(0);

      expect(ids(viewer).sort()).toEqual(["s2", "s4"]);
      act(() => viewer.store.getState().undo());
      expect(ids(viewer).sort()).toEqual(["s1", "s2", "s3", "s4"]);
    });

    it("shows no resize handles for a selection of more than one", async () => {
      const viewer = await openWithSquares();
      select(viewer, "s1");
      await flush(0);
      expect(pageEl(0).querySelectorAll("[data-handle]").length).toBeGreaterThan(0);

      select(viewer, "s1", "s2");
      await flush(0);
      expect(pageEl(0).querySelectorAll("[data-handle]")).toHaveLength(0);
    });

    describe("Properties", () => {
      async function properties(viewer: RenderedViewer, ...list: string[]) {
        select(viewer, ...list);
        act(() => viewer.store.getState().openRightTab("style"));
        await flush();
        return screen.getByRole("complementary", { name: "Properties" });
      }

      it("shows a value that differs between the selected annotations as mixed", async () => {
        const viewer = await openWithSquares();

        const panel = await properties(viewer, "s1", "s2");

        expect(within(panel).getAllByText(/mixed/i).length).toBeGreaterThan(0);
      });

      it("shows no mixed value when the selected annotations agree", async () => {
        const viewer = await openWithSquares();
        act(() =>
          viewer.store.getState().commit((d) => ({
            ...d,
            annotations: d.annotations.map((a) =>
              a.id === "s2" ? { ...a, color: "#FF0000", strokeWidth: 2 } : a,
            ),
          })),
        );

        const panel = await properties(viewer, "s1", "s2");

        expect(within(panel).queryByText(/mixed/i)).toBeNull();
      });

      it("offers only the properties every selected annotation has", async () => {
        const viewer = await openWithSquares();
        seed(viewer, [makeInk({ id: "ink-1", pageId: pageId(viewer, 0) })]);

        const square = await properties(viewer, "s1");
        expect(within(square).getAllByText("Fill").length).toBeGreaterThan(0);

        const both = await properties(viewer, "s1", "ink-1");
        expect(within(both).queryByText("Fill")).toBeNull();
      });

      it("setting a value applies it to all, one undo step", async () => {
        const viewer = await openWithSquares();
        const panel = await properties(viewer, "s1", "s2");

        fireEvent.change(within(panel).getByRole("slider", { name: /Thickness/ }), {
          target: { value: "3" },
        });
        await flush(0);

        expect(
          [byId(viewer, "s1"), byId(viewer, "s2")].map(
            (a) => a?.type === "square" && a.strokeWidth,
          ),
        ).toEqual([3, 3]);
        act(() => viewer.store.getState().undo());
        expect(
          [byId(viewer, "s1"), byId(viewer, "s2")].map(
            (a) => a?.type === "square" && a.strokeWidth,
          ),
        ).toEqual([2, 4]);
      });

      it("locks and unlocks the whole selection, one undo step", async () => {
        const viewer = await openWithSquares();
        const panel = await properties(viewer, "s1", "s2");

        fireEvent.click(within(panel).getByRole("button", { name: "Lock" }));
        await flush(0);

        expect([byId(viewer, "s1")!.locked, byId(viewer, "s2")!.locked]).toEqual([true, true]);
        act(() => viewer.store.getState().undo());
        expect([byId(viewer, "s1")!.locked, byId(viewer, "s2")!.locked]).toEqual([false, false]);
      });

      it("brings several annotations to the front, keeping their order, one undo step", async () => {
        const viewer = await openWithSquares();
        const before = ids(viewer);
        const panel = await properties(viewer, "s1", "s3");

        fireEvent.click(within(panel).getByRole("button", { name: "Bring to front" }));
        await flush(0);

        const order = ids(viewer).filter((id) => id !== "s4");
        expect(order).toEqual(["s2", "s1", "s3"]);
        act(() => viewer.store.getState().undo());
        expect(ids(viewer)).toEqual(before);
      });
    });
  });

  describe("copy, cut and paste (AP1.6)", () => {
    it("pastes on the source page shifted by 10 pt, with new ids, the current author and time, and selects it", async () => {
      const viewer = await openWithSquares();
      const p0 = pageId(viewer, 0);
      seed(viewer, [
        makeSquare({
          id: "rich",
          pageId: p0,
          rect: [100, 300, 200, 400],
          author: "Someone Else",
          authorId: "u-else",
          contents: "keep me",
          createdAt: "2026-01-01T10:00:00.000Z",
          status: "accepted",
          locked: true,
          replies: [
            { id: "r1", author: "X", contents: "reply", createdAt: "2026-01-02T10:00:00.000Z" },
          ],
          sourceId: "12R",
          pdfExtras: { RD: [1, 1, 1, 1] },
          flatten: true,
        }),
      ]);
      select(viewer, "rich");
      const started = new Date().toISOString();

      copy();
      await paste();

      const added = viewer
        .doc()!
        .annotations.filter((a) => !["s1", "s2", "s3", "s4", "rich"].includes(a.id));
      expect(added).toHaveLength(1);
      const [copyOf] = added;
      expect(copyOf.pageId).toBe(p0);
      const [x1, y1, x2, y2] = copyOf.rect;
      expect([x2 - x1, y2 - y1]).toEqual([100, 100]);
      const [dx, dy] = [x1 - 100, y1 - 300];
      expect(Math.max(Math.abs(dx), Math.abs(dy))).toBe(10);
      expect([0, 10]).toContain(Math.abs(dx));
      expect([0, 10]).toContain(Math.abs(dy));
      expect(copyOf).toMatchObject({
        type: "square",
        author: USER.author,
        contents: "keep me",
        status: "none",
        locked: false,
        replies: [],
      });
      expect(copyOf.authorId).toBe(USER.authorId);
      expect(copyOf.createdAt >= started).toBe(true);
      expect(copyOf).not.toHaveProperty("sourceId");
      expect(copyOf).not.toHaveProperty("pdfExtras");
      expect(copyOf.flatten).toBeFalsy();
      expect(selected(viewer)).toEqual([copyOf.id]);
    });

    it("pastes onto another current page at the same positions", async () => {
      const viewer = await openWithSquares();
      select(viewer, "s1", "s3");
      copy();
      act(() => viewer.store.setState({ currentPage: 1 }));

      await paste();

      const p1 = pageId(viewer, 1);
      const pasted = viewer.doc()!.annotations.filter((a) => a.pageId === p1 && a.id !== "s4");
      expect(pasted.map((a) => a.rect).sort()).toEqual(
        [
          [100, 100, 200, 200],
          [100, 600, 200, 700],
        ].sort(),
      );
      expect(selected(viewer)).toEqual(pasted.map((a) => a.id).sort());
    });

    it("clamps a shifted paste to the page", async () => {
      const viewer = await openWithSquares();
      seed(viewer, [
        makeSquare({ id: "edge", pageId: pageId(viewer, 0), rect: [560, 0, 600, 40] }),
      ]);
      select(viewer, "edge");
      copy();

      await paste();

      const copyOf = viewer.doc()!.annotations.at(-1)!;
      expect(copyOf.id).not.toBe("edge");
      const [x1, y1, x2, y2] = copyOf.rect;
      expect([x2 - x1, y2 - y1]).toEqual([40, 40]);
      expect(x1).toBeGreaterThanOrEqual(0);
      expect(y1).toBeGreaterThanOrEqual(0);
      expect(x2).toBeLessThanOrEqual(600);
      expect(y2).toBeLessThanOrEqual(800);
    });

    it("pastes once per Ctrl+V as one undo step", async () => {
      const viewer = await openWithSquares();
      select(viewer, "s1", "s2");
      copy();
      const before = ids(viewer);

      await paste();
      expect(ids(viewer)).toHaveLength(before.length + 2);

      act(() => viewer.store.getState().undo());
      expect(ids(viewer)).toEqual(before);
    });

    it("keeps the clipboard when the viewer is closed and opened again in the same tab", async () => {
      const first = await openWithSquares();
      select(first, "s1");
      copy();
      cleanup();

      const second = await open({ file: { bytes: await makePdf(1), name: "other.pdf" } });
      await paste();

      const annotations = second.doc()!.annotations;
      expect(annotations).toHaveLength(1);
      expect(annotations[0]).toMatchObject({
        type: "square",
        pageId: pageId(second, 0),
        rect: [100, 600, 200, 700],
      });
      expect(annotations[0].id).not.toBe("s1");
    });

    it("Ctrl+C with selected document text is left to the browser", async () => {
      const viewer = await openWithSquares();
      select(viewer, "s1");
      copy(); // clipboard: s1
      const span = glyph({ left: 0, top: 0, right: 50, bottom: 10 });
      select(viewer, "s3");
      const range = document.createRange();
      range.selectNodeContents(span);
      window.getSelection()!.addRange(range);

      const event = new KeyboardEvent("keydown", {
        key: "c",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);

      window.getSelection()!.removeAllRanges();
      await paste();
      const pasted = viewer
        .doc()!
        .annotations.filter((a) => !["s1", "s2", "s3", "s4"].includes(a.id));
      expect(pasted).toHaveLength(1);
      // Still the copy of s1 (top row), not of s3.
      expect(pasted[0].rect[1]).toBeGreaterThan(500);
    });

    it("Ctrl+X with selected document text is left to the browser and deletes nothing", async () => {
      const viewer = await openWithSquares();
      select(viewer, "s1");
      const span = glyph({ left: 0, top: 0, right: 50, bottom: 10 });
      const range = document.createRange();
      range.selectNodeContents(span);
      window.getSelection()!.addRange(range);

      const event = new KeyboardEvent("keydown", {
        key: "x",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(event);
      await flush(0);

      expect(event.defaultPrevented).toBe(false);
      expect(byId(viewer, "s1")).toBeDefined();
    });

    it("cut copies and deletes in one undo step; locked ones are copied but not deleted", async () => {
      const viewer = await openWithSquares();
      act(() =>
        viewer.store.getState().commit((d) => ({
          ...d,
          annotations: d.annotations.map((a) => (a.id === "s2" ? { ...a, locked: true } : a)),
        })),
      );
      select(viewer, "s1", "s2");

      cut();
      await flush(0);

      expect(byId(viewer, "s1")).toBeUndefined();
      expect(byId(viewer, "s2")).toBeDefined();
      act(() => viewer.store.getState().undo());
      expect(byId(viewer, "s1")).toBeDefined();
      act(() => viewer.store.getState().redo());

      await paste();
      const pasted = viewer.doc()!.annotations.filter((a) => !["s2", "s3", "s4"].includes(a.id));
      expect(pasted).toHaveLength(2);
      expect(pasted.every((a) => !a.locked)).toBe(true);
    });

    it("leaves placed signatures out of copy and cut, with a toast", async () => {
      const viewer = await openWithSquares();
      seed(viewer, [signature("sig-1", pageId(viewer, 0))]);
      select(viewer, "s1", "sig-1");

      cut();
      await flush(0);

      expect(byId(viewer, "sig-1")).toBeDefined();
      expect(byId(viewer, "s1")).toBeUndefined();
      expect(toastTexts(viewer)).toContain("Signatures cannot be copied.");
      await paste();
      const stamps = viewer.doc()!.annotations.filter((a) => a.type === "stamp");
      expect(stamps.map((a) => a.id)).toEqual(["sig-1"]);
    });

    it("Ctrl+C on a signature alone copies nothing and shows the toast", async () => {
      const viewer = await openWithSquares();
      seed(viewer, [signature("sig-1", pageId(viewer, 0))]);
      select(viewer, "s3");
      copy(); // clipboard: s3
      select(viewer, "sig-1");

      copy();
      await flush(0);

      expect(toastTexts(viewer)).toContain("Signatures cannot be copied.");
      await paste();
      expect(viewer.doc()!.annotations.filter((a) => a.type === "stamp")).toHaveLength(1);
    });

    it("leaves foreign annotations out of copy and cut, with a toast", async () => {
      const viewer = await renderViewer({
        file: { bytes: await buildForeignAnnotationPdf(), name: "foreign.pdf" },
        ...USER,
      });
      act(() => viewer.store.getState().setZoom(1));
      await flush();
      const p0 = pageId(viewer, 0);
      const foreign = viewer.doc()!.annotations.find((a) => a.id === FOREIGN_NM.root);
      expect(foreign, "foreign fixture square").toBeDefined();
      seed(viewer, [makeSquare({ id: "mine", pageId: p0, rect: [400, 100, 450, 150] })]);
      select(viewer, foreign!.id, "mine");

      cut();
      await flush(0);

      expect(byId(viewer, foreign!.id)).toBeDefined();
      expect(byId(viewer, "mine")).toBeUndefined();
      expect(toastTexts(viewer)).toContain("Some annotations cannot be copied.");
      await paste();
      const after = viewer.doc()!.annotations;
      expect(after).toHaveLength(2);
      const [pasted] = after.filter((a) => a.id !== foreign!.id);
      expect(pasted).toMatchObject({ type: "square", pageId: p0 });
    });
  });

  describe("read-only (AP1.6)", () => {
    it("offers no box selection and no paste", async () => {
      const writer = await openWithSquares();
      select(writer, "s1");
      copy();
      cleanup();

      const viewer = await renderViewer({
        file: {
          bytes: await makePdf(1, [{ name: "stored-a", rect: [100, 600, 200, 700] }]),
          name: "doc.pdf",
        },
        readOnly: true,
      });
      act(() => viewer.store.getState().setZoom(1));
      await flush();
      mockElementFromPoint(() => pageEl(0));

      await drag(0, { x: 50, y: 750 }, { x: 450, y: 550 });
      expect(viewer.store.getState().selection?.ids ?? []).toEqual([]);

      await paste();
      expect(viewer.doc()!.annotations.map((a) => a.id)).toEqual(["stored-a"]);
    });
  });

  describe("Keyboard shortcuts dialog (AP1.7)", () => {
    it("lists Ctrl+A, Ctrl+C, Ctrl+X, Ctrl+V and Shift/Ctrl+click", async () => {
      const viewer = await open();
      act(() => viewer.store.getState().openDialog("shortcuts"));
      await flush();

      const keys = Array.from(openDialog().querySelectorAll("kbd"), (k) => k.textContent ?? "");
      for (const letter of ["A", "C", "X", "V"]) {
        expect(
          keys.some((k) => new RegExp(`Ctrl.*\\+\\s*${letter}\\b`).test(k)),
          `Ctrl + ${letter}`,
        ).toBe(true);
      }
      expect(keys.some((k) => /Shift/.test(k) && /Ctrl/.test(k) && /click/i.test(k))).toBe(true);
    });
  });
});
