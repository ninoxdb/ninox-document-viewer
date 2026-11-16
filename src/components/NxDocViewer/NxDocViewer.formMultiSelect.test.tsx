/**
 * spec-form-designer FD6 (multi-selection in design mode) and FD7 (align, G4).
 * - FD6: in design mode a Select-tool drag from an empty spot (AP1: no annotation, no field, no
 *   text glyph under the pointer; `elementFromPoint` mocked) selects every field whose rectangle
 *   intersects it, never annotations; a box touching only a caption selects its pair. Shift/Ctrl+
 *   click on a field adds or removes it (FormLayer). Ctrl/Cmd+A selects all fields of the page in
 *   design mode and annotations outside it. Group move (drag, arrows) and delete (key, Form panel)
 *   are one undo step each. Outside design mode the box stays annotations-only (AP1).
 * - FD7: with 2 or more units selected in design mode the Form panel shows Align left, Centre
 *   horizontally, Align right, Align top, Centre vertically, Align bottom; boxes align against the
 *   bounding box of the selected boxes; captions follow; a box+caption pair is one unit; one undo
 *   step; hidden with fewer than 2 units.
 *
 * jsdom has no layout: at zoom 1 a page's client point (x, y) is PDF point (x, 800 - y).
 */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSquare, makeWidget } from "../../../tests/fixtures/factories";
import { addAnnotations, addWidget } from "../../lib/model/mutations";
import type { FormWidget, Point } from "../../lib/model/types";
import {
  chooseTool,
  flush,
  makePdf,
  press,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";

const PAGE_HEIGHT = 800;
type SpecWidget = FormWidget & { text?: string };

const pageEl = () => document.querySelectorAll<HTMLElement>(".nxdv-page")[0]!;
const client = (p: Point) => ({ clientX: p.x, clientY: PAGE_HEIGHT - p.y });

function mockElementFromPoint(at: (x: number, y: number) => Element | null) {
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    writable: true,
    value: vi.fn(at),
  });
}

/** Text-layer glyph with the given client rect, for the AP1 "on text" test. */
function glyph(rect: { left: number; top: number; right: number; bottom: number }) {
  const layer =
    pageEl().querySelector<HTMLElement>(".textLayer") ??
    pageEl().appendChild(Object.assign(document.createElement("div"), { className: "textLayer" }));
  const span = document.createElement("span");
  span.textContent = "Lorem";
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

async function drag(from: Point, to: Point, init: Partial<PointerEventInit> = {}) {
  const el = pageEl();
  fireEvent.pointerDown(el, { button: 0, pointerId: 1, detail: 1, ...client(from), ...init });
  fireEvent.pointerMove(el, {
    button: 0,
    pointerId: 1,
    ...client({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }),
    ...init,
  });
  fireEvent.pointerMove(el, { button: 0, pointerId: 1, ...client(to), ...init });
  fireEvent.pointerUp(el, { button: 0, pointerId: 1, ...client(to), ...init });
  await flush(0);
}

async function open() {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(1), name: "doc.pdf" },
    author: "Me",
    ...({ structuralSave: true } as object),
  });
  act(() => viewer.store.getState().setZoom(1));
  await flush(150);
  return viewer;
}

const fields = (viewer: RenderedViewer) => viewer.doc()!.fields as SpecWidget[];
const byId = (viewer: RenderedViewer, id: string) => fields(viewer).find((w) => w.id === id)!;
const isLabel = (w: SpecWidget) => (w.type as string) === "label";
/** Selected fields that are not captions/labels (the units), sorted by id. */
const selectedBoxes = (viewer: RenderedViewer) => {
  const s = viewer.store.getState().selection;
  if (s?.kind !== "widget") return [];
  return s.ids.filter((id) => !isLabel(byId(viewer, id))).sort();
};
const formPanel = () => screen.getByRole("complementary", { name: "Form" });

/** Text fields a (top left), b (top right), c (bottom left) and square s1 on page 1, design mode. */
async function openWithFields() {
  const viewer = await open();
  const pageId = viewer.doc()!.pages[0].id;
  const add = (w: Partial<FormWidget>) =>
    act(() =>
      viewer.store
        .getState()
        .commit((d) => addWidget(d, makeWidget({ pageId, type: "text", ...w }))),
    );
  add({ id: "a", name: "a", rect: [100, 600, 200, 620] });
  add({ id: "b", name: "b", rect: [300, 600, 400, 620] });
  add({ id: "c", name: "c", rect: [100, 300, 200, 320] });
  act(() =>
    viewer.store
      .getState()
      .commit((d) =>
        addAnnotations(d, [makeSquare({ id: "s1", pageId, rect: [450, 580, 550, 680] })]),
      ),
  );
  act(() => viewer.store.setState({ formDesign: true, selection: null }));
  await flush();
  return viewer;
}

const designBox = (name: string) => within(pageEl()).getByRole("button", { name });

async function clickBox(name: string, init: Partial<PointerEventInit> = {}) {
  const el = designBox(name);
  fireEvent.pointerDown(el, { button: 0, pointerId: 1, clientX: 5, clientY: 5, ...init });
  fireEvent.pointerUp(el, { button: 0, pointerId: 1, clientX: 5, clientY: 5, ...init });
  await flush(0);
}

function select(viewer: RenderedViewer, ...ids: string[]) {
  act(() => viewer.store.getState().select({ kind: "widget", ids }));
}

beforeEach(() => {
  mockElementFromPoint(() => pageEl());
});

afterEach(() => {
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
  vi.restoreAllMocks();
});

describe("FD6 multi-selection in design mode", { timeout: 30000 }, () => {
  describe("box", () => {
    it("selects the fields the box intersects, not annotations", async () => {
      const viewer = await openWithFields();

      await drag({ x: 50, y: 750 }, { x: 500, y: 590 });

      expect(viewer.store.getState().selection?.kind).toBe("widget");
      expect(selectedBoxes(viewer)).toEqual(["a", "b"]);
    });

    it("does not start on a text glyph (AP1 empty-spot rule)", async () => {
      const viewer = await openWithFields();
      const span = glyph({ left: 40, top: 40, right: 80, bottom: 60 });
      mockElementFromPoint((x, y) => (x >= 40 && x <= 80 && y >= 40 && y <= 60 ? span : pageEl()));

      await drag({ x: 50, y: 750 }, { x: 500, y: 590 });

      expect(viewer.store.getState().selection).toBeNull();
    });

    it("outside design mode still selects annotations only (AP1)", async () => {
      const viewer = await openWithFields();
      act(() => viewer.store.setState({ formDesign: false }));
      await flush();

      await drag({ x: 50, y: 750 }, { x: 500, y: 590 });

      expect(viewer.store.getState().selection).toEqual({ kind: "annotation", ids: ["s1"] });
    });

    it("a box touching only a caption selects its check box", async () => {
      const viewer = await open();
      chooseTool("Forms", "Check box");
      fireEvent.pointerDown(pageEl(), {
        button: 0,
        pointerId: 1,
        detail: 1,
        ...client({ x: 100, y: 500 }),
      });
      fireEvent.pointerUp(pageEl(), { button: 0, pointerId: 1, ...client({ x: 100, y: 500 }) });
      await flush(0);
      const box = fields(viewer).find((w) => w.type === "checkbox")!;
      const caption = fields(viewer).find(isLabel);
      expect(caption, "caption of the new check box").toBeDefined();
      act(() => viewer.store.setState({ selection: null, tool: "select" }));
      await flush();

      // Starts above the caption, ends inside it, right of the box.
      const x = caption!.rect[0] + 2;
      await drag(
        { x, y: caption!.rect[3] + 15 },
        { x: x + 4, y: (caption!.rect[1] + caption!.rect[3]) / 2 },
      );

      expect(selectedBoxes(viewer)).toEqual([box.id]);
    });
  });

  describe("clicks", () => {
    it("Shift+click on a field adds it, Shift+click on a selected one removes it", async () => {
      const viewer = await openWithFields();
      await clickBox("a");

      await clickBox("b", { shiftKey: true });
      expect(selectedBoxes(viewer)).toEqual(["a", "b"]);

      await clickBox("a", { shiftKey: true });
      expect(selectedBoxes(viewer)).toEqual(["b"]);
    });

    it("Ctrl+click toggles a field", async () => {
      const viewer = await openWithFields();
      await clickBox("a");

      await clickBox("c", { ctrlKey: true });
      expect(selectedBoxes(viewer)).toEqual(["a", "c"]);
      await clickBox("c", { ctrlKey: true });
      expect(selectedBoxes(viewer)).toEqual(["a"]);
    });

    it("a plain click selects only that field (guard)", async () => {
      const viewer = await openWithFields();
      select(viewer, "a", "b");

      await clickBox("c");

      expect(selectedBoxes(viewer)).toEqual(["c"]);
    });
  });

  describe("Ctrl/Cmd+A", () => {
    it.each([["ctrlKey"], ["metaKey"]] as const)(
      "%s+A in design mode selects every field of the page",
      async (key) => {
        const viewer = await openWithFields();

        press("a", { [key]: true });
        await flush(0);

        expect(viewer.store.getState().selection?.kind).toBe("widget");
        expect(selectedBoxes(viewer)).toEqual(["a", "b", "c"]);
      },
    );

    it("outside design mode keeps selecting annotations", async () => {
      const viewer = await openWithFields();
      act(() => viewer.store.setState({ formDesign: false }));

      press("a", { ctrlKey: true });
      await flush(0);

      expect(viewer.store.getState().selection).toEqual({ kind: "annotation", ids: ["s1"] });
    });
  });

  describe("actions on several fields", () => {
    it("dragging one selected field moves all of them, one undo step", async () => {
      const viewer = await openWithFields();
      select(viewer, "a", "b");
      await flush();
      const el = designBox("a");

      fireEvent.pointerDown(el, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(el, { pointerId: 1, clientX: 30, clientY: 20 });
      fireEvent.pointerUp(el, { pointerId: 1, clientX: 30, clientY: 20 });
      await flush(0);

      expect(byId(viewer, "a").rect).toEqual([120, 590, 220, 610]);
      expect(byId(viewer, "b").rect).toEqual([320, 590, 420, 610]);
      expect(byId(viewer, "c").rect).toEqual([100, 300, 200, 320]);
      expect(selectedBoxes(viewer)).toEqual(["a", "b"]);
      act(() => viewer.store.getState().undo());
      expect(byId(viewer, "a").rect).toEqual([100, 600, 200, 620]);
      expect(byId(viewer, "b").rect).toEqual([300, 600, 400, 620]);
    });

    it("arrow keys move all selected fields (Shift: 10), one undo step each", async () => {
      const viewer = await openWithFields();
      select(viewer, "a", "b");

      press("ArrowRight", { shiftKey: true });
      await flush(0);
      press("ArrowUp");
      await flush(0);

      expect(byId(viewer, "a").rect).toEqual([110, 601, 210, 621]);
      expect(byId(viewer, "b").rect).toEqual([310, 601, 410, 621]);
      act(() => viewer.store.getState().undo());
      expect(byId(viewer, "a").rect).toEqual([110, 600, 210, 620]);
      expect(byId(viewer, "b").rect).toEqual([310, 600, 410, 620]);
    });

    it("the Delete key deletes all selected fields, one undo step (guard)", async () => {
      const viewer = await openWithFields();
      select(viewer, "a", "b");

      press("Delete");
      await flush(0);

      expect(fields(viewer).map((w) => w.id)).toEqual(["c"]);
      act(() => viewer.store.getState().undo());
      expect(
        fields(viewer)
          .map((w) => w.id)
          .sort(),
      ).toEqual(["a", "b", "c"]);
    });

    it("Delete in the Form panel deletes all selected fields, one undo step", async () => {
      const viewer = await openWithFields();
      select(viewer, "a", "b");
      act(() => viewer.store.getState().openRightTab("form"));
      await flush();

      fireEvent.click(within(formPanel()).getByRole("button", { name: "Delete" }));
      await flush(0);

      expect(fields(viewer).map((w) => w.id)).toEqual(["c"]);
      act(() => viewer.store.getState().undo());
      expect(
        fields(viewer)
          .map((w) => w.id)
          .sort(),
      ).toEqual(["a", "b", "c"]);
    });
  });
});

describe("FD7 align", { timeout: 30000 }, () => {
  const ALIGN = {
    left: /^align left$/i,
    centreH: /^cent(re|er) horizontally$/i,
    right: /^align right$/i,
    top: /^align top$/i,
    centreV: /^cent(re|er) vertically$/i,
    bottom: /^align bottom$/i,
  } as const;

  /** Three check boxes with captions "Option", placed with the Check box tool, all selected. */
  async function threeBoxes() {
    const viewer = await open();
    for (const at of [
      { x: 100, y: 700 },
      { x: 150, y: 600 },
      { x: 220, y: 500 },
    ]) {
      chooseTool("Forms", "Check box");
      fireEvent.pointerDown(pageEl(), { button: 0, pointerId: 1, detail: 1, ...client(at) });
      fireEvent.pointerUp(pageEl(), { button: 0, pointerId: 1, ...client(at) });
      await flush(0);
    }
    const boxes = fields(viewer).filter((w) => w.type === "checkbox");
    expect(boxes).toHaveLength(3);
    act(() => {
      viewer.store.setState({ formDesign: true, tool: "select" });
      viewer.store.getState().select({ kind: "widget", ids: boxes.map((b) => b.id) });
      viewer.store.getState().openRightTab("form");
    });
    await flush();
    return { viewer, ids: boxes.map((b) => b.id) };
  }

  /** The caption of a box: the label right of it on the same vertical centre. */
  const captionOf = (viewer: RenderedViewer, box: SpecWidget) =>
    fields(viewer).find(
      (w) =>
        isLabel(w) &&
        Math.abs((w.rect[1] + w.rect[3]) / 2 - (box.rect[1] + box.rect[3]) / 2) < 0.01 &&
        w.rect[0] >= box.rect[2],
    );

  async function align(name: RegExp) {
    fireEvent.click(within(formPanel()).getByRole("button", { name }));
    await flush(0);
  }

  // Boxes are 12 × 12 at x 100/150/220 (right 232), tops 700/600/500 (bottom 488).
  it.each([
    ["left", ALIGN.left, (r: number[]) => r[0], [100, 100, 100]],
    ["centre horizontally", ALIGN.centreH, (r: number[]) => (r[0] + r[2]) / 2, [166, 166, 166]],
    ["right", ALIGN.right, (r: number[]) => r[2], [232, 232, 232]],
    ["top", ALIGN.top, (r: number[]) => r[3], [700, 700, 700]],
    ["centre vertically", ALIGN.centreV, (r: number[]) => (r[1] + r[3]) / 2, [594, 594, 594]],
    ["bottom", ALIGN.bottom, (r: number[]) => r[1], [488, 488, 488]],
  ] as const)(
    "align %s moves the boxes to the selection's edge or centre",
    async (_n, name, edge, want) => {
      const { viewer, ids } = await threeBoxes();

      await align(name);

      ids.forEach((id, i) =>
        expect(edge([...byId(viewer, id).rect]), `box ${i}`).toBeCloseTo(want[i]),
      );
      // The other axis is untouched and the boxes keep their size.
      ids.forEach((id) => {
        const r = byId(viewer, id).rect;
        expect(r[2] - r[0]).toBeCloseTo(12);
        expect(r[3] - r[1]).toBeCloseTo(12);
      });
    },
  );

  it("captions follow their boxes and are not aligned on their own", async () => {
    const { viewer, ids } = await threeBoxes();
    const gaps = ids.map(
      (id) => captionOf(viewer, byId(viewer, id))!.rect[0] - byId(viewer, id).rect[2],
    );

    await align(ALIGN.right);
    await align(ALIGN.top);

    ids.forEach((id, i) => {
      const box = byId(viewer, id);
      const caption = captionOf(viewer, box);
      expect(caption, `caption of box ${i}`).toBeDefined();
      expect(caption!.rect[0] - box.rect[2]).toBeCloseTo(gaps[i]);
    });
  });

  it("is one undo step for boxes and captions", async () => {
    const { viewer, ids } = await threeBoxes();
    const before = fields(viewer).map((w) => [w.id, [...w.rect]]);

    await align(ALIGN.left);
    act(() => viewer.store.getState().undo());

    expect(fields(viewer).map((w) => [w.id, [...w.rect]])).toEqual(before);
    expect(ids).toHaveLength(3);
  });

  it("shows the six buttons with two or more units selected", async () => {
    await threeBoxes();

    for (const name of Object.values(ALIGN)) {
      expect(within(formPanel()).getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("hides the buttons with one box selected, also together with its caption", async () => {
    const { viewer, ids } = await threeBoxes();
    const box = byId(viewer, ids[0]);
    const caption = captionOf(viewer, box)!;

    select(viewer, box.id);
    await flush();
    expect(within(formPanel()).queryByRole("button", { name: ALIGN.left })).toBeNull();

    select(viewer, box.id, caption.id);
    await flush();
    expect(within(formPanel()).queryByRole("button", { name: ALIGN.left })).toBeNull();
  });

  it("is not offered outside design mode", async () => {
    const { viewer } = await threeBoxes();

    act(() => viewer.store.setState({ formDesign: false }));
    await flush();

    expect(within(formPanel()).queryByRole("button", { name: ALIGN.left })).toBeNull();
  });
});
