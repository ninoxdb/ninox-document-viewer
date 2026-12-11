/**
 * AC7: annotations survive save (XFDF export) and reopen (same PDF plus that XFDF), including
 * annotations embedded in the PDF and the user's deletions of them.
 */
import { describe, expect, it } from "vitest";
import { HOST_SAMPLE_XFDF } from "../../../tests/fixtures/xfdf/hostSample";
import { parseXfdf } from "../../lib/xfdf/parseXfdf";
import { flush, makePdf, press, renderViewer, type RenderedViewer } from "../../test/renderViewer";

/** Opens `bytes` with an optional stored XFDF, as the host does on every view. */
async function reopen(bytes: Uint8Array, xfdf?: string): Promise<RenderedViewer> {
  const viewer = await renderViewer({ file: { bytes, name: "doc.pdf" }, xfdf });
  return viewer;
}

function ids(viewer: RenderedViewer): string[] {
  return (viewer.doc()?.annotations ?? []).map((a) => a.id).sort();
}

async function deleteAnnotation(viewer: RenderedViewer, id: string): Promise<void> {
  viewer.store.getState().select({ kind: "annotation", ids: [id] });
  press("Delete");
  await flush();
  expect(ids(viewer)).not.toContain(id);
}

describe("XFDF round trip through the viewer", { timeout: 30000 }, () => {
  it("re-exports XFDF in the format the host stores without losing annotations", async () => {
    const viewer = await reopen(await makePdf(), HOST_SAMPLE_XFDF);
    const pages = viewer.doc()!.pages;
    const summary = (xml: string) =>
      parseXfdf(xml, pages, [])
        .annotations.map((a) => ({ id: a.id, type: a.type, author: a.author, color: a.color }))
        .sort((a, b) => a.id.localeCompare(b.id));

    const exported = viewer.handle.exportXfdf();

    expect(summary(exported)).toEqual(summary(HOST_SAMPLE_XFDF));
    expect(summary(exported).map((a) => a.id)).toEqual(["circle-1", "ink-1", "sq-1"]);
  });

  it("does not duplicate embedded annotations when the PDF is reopened with its saved XFDF", async () => {
    const pdf = await makePdf(1, [{ name: "embedded-named" }, {}]);
    const first = await reopen(pdf);
    expect(first.doc()?.annotations).toHaveLength(2);
    const saved = first.handle.exportXfdf();
    first.unmount();

    const second = await reopen(pdf, saved);

    expect(second.doc()?.annotations).toHaveLength(2);
    expect(new Set(ids(second)).size).toBe(2);
  });

  it("gives an embedded annotation without /NM the same id on every open", async () => {
    const pdf = await makePdf(1, [{}]);
    const first = await reopen(pdf);
    const firstIds = ids(first);
    first.unmount();

    const second = await reopen(pdf);

    expect(firstIds).toHaveLength(1);
    expect(ids(second)).toEqual(firstIds);
  });

  it.each([
    { label: "with /NM", squares: [{ name: "embedded-named" }, { name: "embedded-kept" }] },
    { label: "without /NM", squares: [{}, { name: "embedded-kept" }] },
  ])(
    "keeps a deleted embedded annotation ($label) deleted after two save and reopen cycles",
    async ({ squares }) => {
      const pdf = await makePdf(1, squares);
      const first = await reopen(pdf);
      const deleted = ids(first).find((id) => id !== "embedded-kept")!;
      await deleteAnnotation(first, deleted);
      const firstSave = first.handle.exportXfdf();
      first.unmount();

      const second = await reopen(pdf, firstSave);
      expect(ids(second)).toEqual(["embedded-kept"]);
      const secondSave = second.handle.exportXfdf();
      second.unmount();

      const third = await reopen(pdf, secondSave);
      expect(ids(third)).toEqual(["embedded-kept"]);
    },
  );

  it("keeps the deletion when the deleted embedded annotation was the only one", async () => {
    const pdf = await makePdf(1, [{ name: "embedded-only" }]);
    const first = await reopen(pdf);
    await deleteAnnotation(first, "embedded-only");
    const saved = first.handle.exportXfdf();
    first.unmount();

    const second = await reopen(pdf, saved);

    expect(ids(second)).toEqual([]);
  });
});
