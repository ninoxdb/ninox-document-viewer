/**
 * Handle method `markSaved()` (versioning contract): after a mid-session host save the saved
 * state is the new baseline for `isChangedSinceOpen()` and `hostXfdfImported()`.
 */
import { describe, expect, it } from "vitest";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import { act } from "@testing-library/react";
import { addCommentViaUi, makePdf, renderViewer } from "../../test/renderViewer";
import { deletePages } from "../../lib/model/mutations";

const SQUARE =
  '<square page="0" rect="100,100,200,200" color="#FF0000" name="sq" title="Stored" />';

describe("NinoxDocumentViewer handle markSaved", { timeout: 30000 }, () => {
  it("makes isChangedSinceOpen false after a change was saved", async () => {
    const viewer = await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" } });
    await addCommentViaUi();
    expect(viewer.handle.isChangedSinceOpen()).toBe(true);

    act(() => viewer.handle.markSaved());

    expect(viewer.handle.isChangedSinceOpen()).toBe(false);
  });

  it("makes hasStructuralChanges false after a structural change was saved", async () => {
    const viewer = await renderViewer({
      file: { bytes: await makePdf(2), name: "doc.pdf" },
      ...({ structuralSave: true } as object),
    });
    act(() => viewer.store.getState().commit((d) => deletePages(d, [d.pages[1].id])));
    expect(viewer.handle.hasStructuralChanges()).toBe(true);

    act(() => viewer.handle.markSaved());

    expect(viewer.handle.hasStructuralChanges()).toBe(false);
  });

  it("compares later changes against the saved state", async () => {
    const viewer = await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" } });
    await addCommentViaUi();
    act(() => viewer.handle.markSaved());

    await addCommentViaUi();

    expect(viewer.handle.isChangedSinceOpen()).toBe(true);
  });

  it("makes hostXfdfImported refer to the saved state", async () => {
    // A wrong root element is a parse warning: the host xfdf was not imported cleanly.
    const viewer = await renderViewer({
      file: { bytes: await makePdf(), name: "doc.pdf" },
      xfdf: xfdfDocument(SQUARE)
        .replace(/<xfdf\b/, "<notxfdf")
        .replace(/<\/xfdf>/, "</notxfdf>"),
    });
    expect(viewer.handle.hostXfdfImported()).toBe(false);

    act(() => viewer.handle.markSaved());

    expect(viewer.handle.hostXfdfImported()).toBe(true);
  });
});
