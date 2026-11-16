/**
 * spec-live-check-2 L2-1, L2-2, L2-4: dragging the resize handle (`data-handle="se"`) of a check
 * box keeps it square, moves its caption next to it and is one undo step.
 *
 * jsdom has no layout: at zoom 1 a page's client point (x, y) is PDF point (x, 800 - y).
 */
import { act, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createWidget } from "../../lib/annotations/create";
import { addWithCaption, captionRect } from "../../lib/model/formDesign";
import type { FormWidget, PdfRect } from "../../lib/model/types";
import { flush, makePdf, renderViewer, type RenderedViewer } from "../../test/renderViewer";

const BOX: PdfRect = [100, 688, 112, 700];

type Caption = FormWidget & { text?: string };

const pageEl = () => document.querySelectorAll<HTMLElement>(".nxdv-page")[0]!;
const fields = (viewer: RenderedViewer) => viewer.doc()!.fields as Caption[];

async function openWithCheckbox() {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(1), name: "doc.pdf" },
    author: "Me",
    // Field edits are structural changes and only allowed with structural save (D-6).
    ...({ structuralSave: true } as object),
  });
  act(() => viewer.store.getState().setZoom(1));
  const pageId = viewer.doc()!.pages[0].id;
  const box = { ...createWidget(pageId, "checkbox", BOX, "agree"), fontSize: 10 };
  act(() => viewer.store.getState().commit((d) => addWithCaption(d, box, "Ja oder nein")));
  act(() => {
    viewer.store.setState({ formDesign: true });
    viewer.store.getState().select({ kind: "widget", ids: [box.id] });
  });
  await flush(100);
  return { viewer, box };
}

/** Drags the south-east handle by (dx, dy) screen pixels (dy grows downwards). */
async function dragHandle(dx: number, dy: number) {
  const handle = pageEl().querySelector<HTMLElement>('[data-handle="se"]');
  if (!handle) throw new Error("No resize handle for the selected check box");
  fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 5, clientY: 5 });
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 5 + dx, clientY: 5 + dy });
  fireEvent.pointerUp(handle, { pointerId: 1, clientX: 5 + dx, clientY: 5 + dy });
  await flush(0);
}

describe("check box resize by handle (L2-1, L2-2, L2-4)", { timeout: 30000 }, () => {
  it("keeps the box square at the longer side with its top-left fixed", async () => {
    const { viewer, box } = await openWithCheckbox();

    await dragHandle(30, 10);

    // Width 12 + 30 = 42 beats height 12 + 10 = 22.
    expect(fields(viewer).find((w) => w.id === box.id)!.rect).toEqual([100, 658, 142, 700]);
  });

  it("moves the caption next to the new box, keeping its font size", async () => {
    const { viewer, box } = await openWithCheckbox();

    await dragHandle(30, 10);

    const newBox = fields(viewer).find((w) => w.id === box.id)!.rect;
    const caption = fields(viewer).find((w) => w.captionOf === box.id)!;
    expect(caption.fontSize).toBe(10);
    expect(caption.rect).toEqual(captionRect(newBox, 10, "Ja oder nein"));
  });

  it("is one undo step that restores box and caption", async () => {
    const { viewer, box } = await openWithCheckbox();
    const captionBefore = fields(viewer).find((w) => w.captionOf === box.id)!.rect;

    await dragHandle(30, 10);
    // Guard: the gesture moved the caption, so the restore below is a real one.
    expect(fields(viewer).find((w) => w.captionOf === box.id)!.rect).not.toEqual(captionBefore);
    act(() => viewer.store.getState().undo());

    expect(fields(viewer).find((w) => w.id === box.id)!.rect).toEqual(BOX);
    expect(fields(viewer).find((w) => w.captionOf === box.id)!.rect).toEqual(captionBefore);
  });
});
