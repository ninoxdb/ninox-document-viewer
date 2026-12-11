/**
 * spec AP2.6, AP3.2, AP3.6, AP5: callouts and carets through the viewer's save paths.
 * - An imported Acrobat-style callout is editable and not foreign. Embed round trip
 *   (exportAnnotatedPdf → reopen) of an imported replace mark in both group directions: exactly one strike-out and one caret in the
 *   output, one editable caret after reopening, nothing foreign (`/CL`, `/Sy` are reproducible).
 * - Viewer-made (XFDF-loaded) callouts survive `.xfdf` save/reopen; carets also embed/reopen.
 */
import { PDFDocument } from "@cantoo/pdf-lib";
import { cleanup } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  buildCalloutPdf,
  buildReplacePdf,
  CALLOUT_XFDF,
  CARET,
  INSERT_CARET_XFDF,
  replaceXfdf,
} from "../../../tests/fixtures/calloutCaretPdfs";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import type { Annotation } from "../../lib/model/types";
import { makePdf, renderViewer, type RenderedViewer } from "../../test/renderViewer";
import type { NinoxDocumentViewerHandle } from "./NinoxDocumentViewer";

type EmbedHandle = NinoxDocumentViewerHandle & {
  canEmbedAnnotations(): Promise<boolean>;
  exportAnnotatedPdf(): Promise<Uint8Array>;
};
const h = (viewer: RenderedViewer) => viewer.handle as EmbedHandle;

const open = (bytes: Uint8Array, xfdf?: string) =>
  renderViewer({ file: { bytes, name: "doc.pdf" }, ...(xfdf ? { xfdf } : {}) });

/** What must survive a round trip, without ids, sources and dates. */
function essence(a: Annotation | undefined): Record<string, unknown> {
  if (!a) return {};
  const dropped = new Set(["id", "sourceId", "pageId", "modifiedAt", "createdAt", "pdfExtras"]);
  return Object.fromEntries(Object.entries(a).filter(([key]) => !dropped.has(key)));
}

async function subtypes(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  return annotDicts(doc, 0).map((d) => subtypeOf(d) ?? "");
}

/** Exports the annotated PDF and opens it again in a fresh viewer. */
async function embedAndReopen(viewer: RenderedViewer) {
  const bytes = await h(viewer).exportAnnotatedPdf();
  cleanup();
  const again = await open(bytes);
  return { bytes, again };
}

describe("callout and caret round trips (AP2.6, AP3.6, AP5)", { timeout: 30000 }, () => {
  // The PDF embed round trip of callouts runs in node (free text fonts need fontkit in node):
  // src/lib/export/calloutCaret.roundTrip.test.ts.
  it("imports an Acrobat-style callout as editable and not foreign", async () => {
    const viewer = await open((await buildCalloutPdf()).bytes);

    expect(viewer.doc()!.annotations).toHaveLength(1);
    expect(viewer.doc()!.annotations[0]).toHaveProperty("callout");
    expect(await h(viewer).canEmbedAnnotations()).toBe(true);
  });

  it("keeps a viewer-made callout through .xfdf save and reopen", async () => {
    const pdf = await makePdf();
    const viewer = await open(pdf, CALLOUT_XFDF);
    const [before] = viewer.doc()!.annotations;
    expect(before).toHaveProperty("callout");
    const saved = viewer.handle.exportXfdf();
    cleanup();

    const again = await open(pdf, saved);

    // No import warning, so the host does not fall back to read-only (SEC3).
    expect(again.handle.hostXfdfImported()).toBe(true);
    expect(again.doc()!.annotations.map(essence)).toEqual([essence(before)]);
  });

  it.each(["caret", "strikeout"] as const)(
    "an imported replace mark whose %s is the parent leaves exactly one strike-out and one caret after embed",
    async (parent) => {
      const viewer = await open((await buildReplacePdf({ parent })).bytes);
      expect(viewer.doc()!.annotations.map((a) => a.type)).toEqual(["caret"]);

      const { bytes, again } = await embedAndReopen(viewer);

      const types = await subtypes(bytes);
      expect(types.filter((t) => t === "StrikeOut")).toHaveLength(1);
      expect(types.filter((t) => t === "Caret")).toHaveLength(1);
      const annotations = again.doc()!.annotations;
      expect(annotations.map((a) => a.type)).toEqual(["caret"]);
      expect(annotations[0]).toMatchObject({ contents: CARET.replacement });
      expect(annotations[0]).toHaveProperty("replaced");
      expect(await h(again).canEmbedAnnotations()).toBe(true);
    },
  );

  it("a replace mark with a foreign member is left untouched in the PDF", async () => {
    const viewer = await open((await buildReplacePdf({ foreign: "strikeout" })).bytes);
    expect(viewer.doc()!.annotations).toEqual([]);

    const bytes = await h(viewer).exportAnnotatedPdf();

    const types = await subtypes(bytes);
    expect(types.filter((t) => t === "StrikeOut")).toHaveLength(1);
    expect(types.filter((t) => t === "Caret")).toHaveLength(1);
  });

  it.each([
    ["insert caret", INSERT_CARET_XFDF],
    ["replace mark", replaceXfdf("caret")],
  ])(
    "a viewer-made %s survives .xfdf save/reopen and embed/reopen, not foreign",
    async (_label, xfdf) => {
      const pdf = await makePdf();
      const viewer = await open(pdf, xfdf);
      const [before] = viewer.doc()!.annotations;
      expect(before?.type).toBe("caret");
      const saved = viewer.handle.exportXfdf();
      cleanup();

      const fromXfdf = await open(pdf, saved);
      expect(fromXfdf.handle.hostXfdfImported()).toBe(true);
      expect(fromXfdf.doc()!.annotations.map(essence)).toEqual([essence(before)]);

      const { again } = await embedAndReopen(fromXfdf);
      expect(again.doc()!.annotations.map(essence)).toEqual([essence(before)]);
      expect(await h(again).canEmbedAnnotations()).toBe(true);
    },
  );
});
