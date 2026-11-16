/**
 * spec AP2.1/AP2.3 (Callout tool), AP3.1/AP3.3/AP3.7 (Insert text, Replace text), AP5
 * (undo). The callout's geometry is read through its standard XFDF serialization
 * (`callout="tip,knee,end"`, `fringe`, `rect`), so the tests do not depend on the model's inner
 * field names.
 *
 * jsdom has no layout: at zoom 1 a page's client point (x, y) is PDF point (x, 800 - y). It also
 * lacks `caretPositionFromPoint` and range rects; they are mocked as one text-layer line
 * "Hello world" at client x 100 + 10 px per character, y 40..52 (PDF y 748..760).
 */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { XFDF_NAMESPACE } from "../../../tests/fixtures/xfdf/xfdf";
import { makeModel } from "../../../tests/fixtures/factories";
import type { Annotation, Point } from "../../lib/model/types";
import { serializeXfdf } from "../../lib/xfdf/serializeXfdf";
import { commentCards, expandAll } from "../../test/comments";
import {
  chooseTool,
  flush,
  makePdf,
  ribbon,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";

const PAGE_HEIGHT = 800;
const BOX_HANDLES = new Set(["nw", "n", "ne", "e", "se", "s", "sw", "w"]);

const pageEl = (index = 0) => document.querySelectorAll<HTMLElement>(".nxdv-page")[index]!;
const client = (p: Point) => ({ clientX: p.x, clientY: PAGE_HEIGHT - p.y });

async function open() {
  const viewer = await renderViewer({ file: { bytes: await makePdf(1), name: "doc.pdf" } });
  act(() => viewer.store.getState().setZoom(1));
  await flush();
  return viewer;
}

async function drag(from: Point, to: Point, target: HTMLElement = pageEl()) {
  fireEvent.pointerDown(target, { button: 0, pointerId: 1, detail: 1, ...client(from) });
  fireEvent.pointerMove(pageEl(), {
    button: 0,
    pointerId: 1,
    ...client({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }),
  });
  fireEvent.pointerMove(pageEl(), { button: 0, pointerId: 1, ...client(to) });
  fireEvent.pointerUp(pageEl(), { button: 0, pointerId: 1, ...client(to) });
  await flush(0);
}
async function click(at: Point) {
  fireEvent.pointerDown(pageEl(), { button: 0, pointerId: 1, detail: 1, ...client(at) });
  fireEvent.pointerUp(pageEl(), { button: 0, pointerId: 1, ...client(at) });
  await flush(0);
}

/** Standard XFDF view of one annotation: callout points, inner box and rect. */
function geometry(viewer: RenderedViewer, annotation: Annotation) {
  const xml = serializeXfdf(makeModel({ pages: viewer.doc()!.pages, annotations: [annotation] }));
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const el = doc.getElementsByTagNameNS(XFDF_NAMESPACE, "annots")[0].firstElementChild!;
  const nums = (name: string) =>
    (el.getAttribute(name) ?? "").split(",").filter(Boolean).map(Number);
  const rect = nums("rect");
  const [l = 0, t = 0, r = 0, b = 0] = nums("fringe");
  const callout = nums("callout");
  return {
    tip: { x: callout[0], y: callout[1] },
    knee: callout.length === 6 ? { x: callout[2], y: callout[3] } : null,
    box: [rect[0] + l, rect[1] + b, rect[2] - r, rect[3] - t],
    callout,
  };
}

const only = (viewer: RenderedViewer) => {
  const list = viewer.doc()!.annotations;
  expect(list).toHaveLength(1);
  return list[0];
};

const near = (actual: number, expected: number, tolerance = 1) =>
  expect(Math.abs(actual - expected), `${actual} ≈ ${expected}`).toBeLessThanOrEqual(tolerance);

/** Annotate-tab tool names in display order. */
function annotateTools(): string[] {
  fireEvent.click(within(ribbon()).getAllByRole("tab", { name: "Annotate" })[0]);
  return within(ribbon())
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "");
}

// --- text layer mocks ------------------------------------------------------------------------

const LINE = { top: 40, bottom: 52, left: 100, char: 10 };
let restoreRange: (() => void) | null = null;

function rectOf(left: number, right: number) {
  const r = {
    left,
    right,
    top: LINE.top,
    bottom: LINE.bottom,
    x: left,
    y: LINE.top,
    width: right - left,
    height: LINE.bottom - LINE.top,
  };
  return { ...r, toJSON: () => r } as DOMRect;
}

/**
 * One text-layer span "Hello world" on page 1. `caretPositionFromPoint` maps a client x to the
 * nearest character boundary; `caretX` overrides the reported caret rect (to test the 20 px rule),
 * `none` makes it report no text.
 */
function mockTextLine(options: { caretX?: number; none?: boolean } = {}) {
  const page = pageEl();
  // The page box at the client origin (jsdom reports 0 × 0), so range rects fall inside it.
  const pageBox = {
    left: 0,
    top: 0,
    right: 600,
    bottom: PAGE_HEIGHT,
    x: 0,
    y: 0,
    width: 600,
    height: PAGE_HEIGHT,
  };
  page.getBoundingClientRect = () => ({ ...pageBox, toJSON: () => pageBox }) as DOMRect;
  const layer =
    page.querySelector<HTMLElement>(".textLayer") ??
    page.appendChild(Object.assign(document.createElement("div"), { className: "textLayer" }));
  const span = document.createElement("span");
  span.textContent = "Hello world";
  layer.appendChild(span);
  const node = span.firstChild as Text;
  const offsetAt = (x: number) =>
    Math.max(0, Math.min(11, Math.round((x - LINE.left) / LINE.char)));
  const xOf = (offset: number) => LINE.left + offset * LINE.char;
  Object.defineProperty(document, "caretPositionFromPoint", {
    configurable: true,
    writable: true,
    value: vi.fn((x: number) => {
      if (options.none) return null;
      const offset = offsetAt(x);
      const caretX = options.caretX ?? xOf(offset);
      return { offsetNode: node, offset, getClientRect: () => rectOf(caretX, caretX) };
    }),
  });
  const proto = Range.prototype as Range & Record<string, unknown>;
  const saved = { rects: proto.getClientRects, box: proto.getBoundingClientRect };
  const boxOf = (range: Range) => {
    const start = range.startContainer === node ? range.startOffset : 0;
    const end = range.endContainer === node ? range.endOffset : start;
    const caretX = options.caretX;
    return start === end && caretX !== undefined
      ? rectOf(caretX, caretX)
      : rectOf(xOf(start), xOf(end));
  };
  proto.getClientRects = function (this: Range) {
    const box = boxOf(this);
    return Object.assign([box], {
      item: (i: number) => (i === 0 ? box : null),
    }) as unknown as DOMRectList;
  };
  proto.getBoundingClientRect = function (this: Range) {
    return boxOf(this);
  };
  restoreRange = () => {
    proto.getClientRects = saved.rects;
    proto.getBoundingClientRect = saved.box;
  };
  return span;
}

afterEach(() => {
  restoreRange?.();
  restoreRange = null;
  delete (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
  window.getSelection()?.removeAllRanges();
  vi.restoreAllMocks();
});

const commentsOpen = (viewer: RenderedViewer) => {
  const { open: isOpen, tab } = viewer.store.getState().settings.rightSidebar;
  return isOpen && tab === "comments";
};

describe("Callout tool (AP2.1, AP2.3)", { timeout: 30000 }, () => {
  it("sits in the Annotate tab next to Text", async () => {
    await open();

    const tools = annotateTools();
    expect(tools.indexOf("Callout")).toBe(tools.indexOf("Text") + 1);
  });

  it("drag: the press point is the arrow tip, the box goes where the pointer is released, typing starts", async () => {
    const viewer = await open();
    chooseTool("Annotate", "Callout");

    await drag({ x: 100, y: 400 }, { x: 250, y: 550 });

    const callout = only(viewer);
    expect(callout.type).toBe("freetext");
    expect(callout).toHaveProperty("callout");
    const { tip, box } = geometry(viewer, callout);
    near(tip.x, 100);
    near(tip.y, 400);
    expect(box[0] - 1 <= 250 && 250 <= box[2] + 1 && box[1] - 1 <= 550 && 550 <= box[3] + 1).toBe(
      true,
    );
    expect(box[0] > 100 || box[1] > 400).toBe(true);
    expect(viewer.store.getState().editingId).toBe(callout.id);
  });

  it("click: places a Text-tool-sized box 60 pt to the upper right of the tip", async () => {
    const viewer = await open();
    chooseTool("Annotate", "Callout");

    await click({ x: 100, y: 400 });

    const callout = only(viewer);
    const { tip, box } = geometry(viewer, callout);
    near(tip.x, 100);
    near(tip.y, 400);
    near(box[0], 160);
    near(box[1], 460);
    near(box[2] - box[0], 200);
    near(box[3] - box[1], 30);
    expect(viewer.store.getState().editingId).toBe(callout.id);
  });

  it("creating a callout is one undo step", async () => {
    const viewer = await open();
    chooseTool("Annotate", "Callout");
    await drag({ x: 100, y: 400 }, { x: 250, y: 550 });

    act(() => viewer.store.getState().undo());

    expect(viewer.doc()!.annotations).toHaveLength(0);
  });

  async function placedCallout() {
    const viewer = await open();
    chooseTool("Annotate", "Callout");
    await drag({ x: 100, y: 400 }, { x: 250, y: 550 });
    act(() => viewer.store.setState({ editingId: null, tool: "select" }));
    act(() => viewer.store.getState().select({ kind: "annotation", ids: [only(viewer).id] }));
    await flush(0);
    return viewer;
  }

  it("dragging the box moves box and knee; the tip stays", async () => {
    const viewer = await placedCallout();
    const before = geometry(viewer, only(viewer));
    const inside = {
      x: (before.box[0] + before.box[2]) / 2,
      y: (before.box[1] + before.box[3]) / 2,
    };

    await drag(inside, { x: inside.x + 20, y: inside.y + 10 });

    const after = geometry(viewer, only(viewer));
    expect(after.tip).toEqual(before.tip);
    expect(after.box).toEqual([
      before.box[0] + 20,
      before.box[1] + 10,
      before.box[2] + 20,
      before.box[3] + 10,
    ]);
    if (before.knee) expect(after.knee).toEqual({ x: before.knee.x + 20, y: before.knee.y + 10 });
    act(() => viewer.store.getState().undo());
    expect(geometry(viewer, only(viewer)).box).toEqual(before.box);
  });

  it("dragging the tip handle moves only the tip", async () => {
    const viewer = await placedCallout();
    const before = geometry(viewer, only(viewer));
    const tipHandles = [...pageEl().querySelectorAll<HTMLElement>("[data-handle]")].filter(
      (h) => !BOX_HANDLES.has(h.dataset.handle ?? ""),
    );
    expect(tipHandles, "one tip handle besides the box handles").toHaveLength(1);

    await drag(before.tip, { x: 80, y: 380 }, tipHandles[0]);

    const after = geometry(viewer, only(viewer));
    near(after.tip.x, 80);
    near(after.tip.y, 380);
    expect(after.box).toEqual(before.box);
  });

  it("resizing the box keeps the tip", async () => {
    const viewer = await placedCallout();
    const before = geometry(viewer, only(viewer));
    const ne = pageEl().querySelector<HTMLElement>('[data-handle="ne"]');
    expect(ne).not.toBeNull();

    await drag(
      { x: before.box[2], y: before.box[3] },
      { x: before.box[2] + 40, y: before.box[3] + 20 },
      ne!,
    );

    const after = geometry(viewer, only(viewer));
    expect(after.tip).toEqual(before.tip);
    expect(after.box[2]).toBeGreaterThan(before.box[2]);
  });
});

describe("Insert text tool (AP3.1, AP3.7)", { timeout: 30000 }, () => {
  it("sits in the Annotate tab", async () => {
    await open();

    expect(annotateTools()).toContain("Insert text");
  });

  it("snaps the caret to the nearest character boundary and opens the comment editor", async () => {
    const viewer = await open();
    mockTextLine();
    chooseTool("Annotate", "Insert text");

    await click({ x: 103, y: PAGE_HEIGHT - 46 });

    const caret = only(viewer);
    expect(caret).toMatchObject({ type: "caret", color: "#1D4ED8", contents: "" });
    expect(caret).not.toHaveProperty("replaced");
    near((caret.rect[0] + caret.rect[2]) / 2, 100, 2);
    expect(caret.rect[1] < 760 && caret.rect[3] > 748).toBe(true);
    expect(commentsOpen(viewer)).toBe(true);
  });

  it("puts the caret at the click point when the nearest caret is more than 20 px away", async () => {
    const viewer = await open();
    mockTextLine({ caretX: 130 });
    chooseTool("Annotate", "Insert text");

    await click({ x: 103, y: PAGE_HEIGHT - 46 });

    near((only(viewer).rect[0] + only(viewer).rect[2]) / 2, 103, 2);
  });

  it("snaps when the nearest caret is within 20 px", async () => {
    const viewer = await open();
    mockTextLine({ caretX: 120 });
    chooseTool("Annotate", "Insert text");

    await click({ x: 103, y: PAGE_HEIGHT - 46 });

    near((only(viewer).rect[0] + only(viewer).rect[2]) / 2, 120, 2);
  });

  it("puts the caret at the click point where there is no text", async () => {
    const viewer = await open();
    mockTextLine({ none: true });
    chooseTool("Annotate", "Insert text");

    await click({ x: 300, y: 300 });

    const caret = only(viewer);
    near((caret.rect[0] + caret.rect[2]) / 2, 300, 2);
    expect(caret.rect[1] <= 300 + 20 && caret.rect[3] >= 300 - 20).toBe(true);
  });

  it("placing a caret is one undo step", async () => {
    const viewer = await open();
    mockTextLine({ none: true });
    chooseTool("Annotate", "Insert text");
    await click({ x: 300, y: 300 });

    act(() => viewer.store.getState().undo());

    expect(viewer.doc()!.annotations).toHaveLength(0);
  });
});

describe("Replace text tool (AP3.3, AP3.7)", { timeout: 30000 }, () => {
  it("harness guard: the mocked text line drives today's strike-out tool", async () => {
    const viewer = await open();
    mockTextLine();
    chooseTool("Annotate", "Strike-out");

    await drag({ x: 100, y: PAGE_HEIGHT - 46 }, { x: 150, y: PAGE_HEIGHT - 46 });

    const strike = only(viewer);
    expect(strike.type).toBe("strikeout");
    const xs = (strike as { quadPoints: number[] }).quadPoints.filter((_, i) => i % 2 === 0);
    near(Math.min(...xs), 100);
    near(Math.max(...xs), 150);
  });

  it("sits in the Annotate tab", async () => {
    await open();

    expect(annotateTools()).toContain("Replace text");
  });

  async function replaceHello() {
    const viewer = await open();
    mockTextLine();
    chooseTool("Annotate", "Replace text");
    await drag({ x: 100, y: PAGE_HEIGHT - 46 }, { x: 150, y: PAGE_HEIGHT - 46 });
    return viewer;
  }

  it("creates ONE caret that holds the struck-out text and sits at the end of the selection", async () => {
    const viewer = await replaceHello();

    const caret = only(viewer);
    expect(caret).toMatchObject({ type: "caret", color: "#1D4ED8", contents: "" });
    const quads = (caret as { replaced?: { quadPoints: number[] } }).replaced?.quadPoints ?? [];
    expect(quads).toHaveLength(8);
    const xs = quads.filter((_, i) => i % 2 === 0);
    const ys = quads.filter((_, i) => i % 2 === 1);
    near(Math.min(...xs), 100);
    near(Math.max(...xs), 150);
    near(Math.min(...ys), 748);
    near(Math.max(...ys), 760);
    near((caret.rect[0] + caret.rect[2]) / 2, 150, 3);
    expect(commentsOpen(viewer)).toBe(true);
  });

  it("is one mark: delete removes it whole, one comment card, undo restores it in one step", async () => {
    const viewer = await replaceHello();
    const caret = only(viewer);
    act(() => viewer.store.getState().openRightTab("comments"));
    await flush();
    await expandAll();
    expect(commentCards()).toHaveLength(1);

    act(() => viewer.store.getState().select({ kind: "annotation", ids: [caret.id] }));
    fireEvent.keyDown(document.body, { key: "Delete" });
    await flush(0);
    expect(viewer.doc()!.annotations).toHaveLength(0);

    act(() => viewer.store.getState().undo());
    expect(viewer.doc()!.annotations).toEqual([caret]);
    act(() => viewer.store.getState().undo());
    expect(viewer.doc()!.annotations).toHaveLength(0);
  });

  it("the default colour can be changed in Properties", async () => {
    const viewer = await replaceHello();
    act(() => viewer.store.getState().select({ kind: "annotation", ids: [only(viewer).id] }));
    act(() => viewer.store.getState().openRightTab("style"));
    await flush();

    const panel = screen.getByRole("complementary", { name: "Properties" });
    expect(within(panel).getAllByText("Color").length).toBeGreaterThan(0);
  });
});
