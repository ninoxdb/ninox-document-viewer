/**
 * spec-hardening D-5: an annotation with detail the writer cannot reproduce ("foreign") blocks
 * embedding annotations into the PDF (`canEmbedAnnotations()` false, the host keeps the .xfdf).
 * Allowlisted detail (an Acrobat note's NoZoom|NoRotate flags, `/RC`, `/Popup`; `/RD`; `/IT`) is
 * not foreign, and an annotation without `/AP /N` never is. The viewer's own notes round-trip as
 * not foreign (NinoxDocumentViewer.embedAnnotations.test.tsx, "round-trips annotations with stable ids").
 */
import { describe, expect, it } from "vitest";
import {
  buildAcrobatNotesPdf,
  buildForeignAnnotationPdf,
} from "../../../tests/fixtures/dataSafetyPdfs";
import { renderViewer } from "../../test/renderViewer";

const open = async (bytes: Uint8Array) => renderViewer({ file: { bytes, name: "doc.pdf" } });

describe("NinoxDocumentViewer foreign annotation detail (D-5)", { timeout: 30000 }, () => {
  it("an Acrobat-style note, a square with /RD and a free text with /IT are not foreign", async () => {
    const viewer = await open(await buildAcrobatNotesPdf());

    expect(viewer.doc()?.annotations).toHaveLength(3);
    expect(await viewer.handle.canEmbedAnnotations()).toBe(true);
  });

  it("a cloud-border square with an /AP is foreign", async () => {
    const viewer = await open(await buildForeignAnnotationPdf());

    expect(viewer.doc()?.annotations.some((a) => a.type === "square")).toBe(true);
    expect(await viewer.handle.canEmbedAnnotations()).toBe(false);
  });

  it("a cloud-border square without an /AP is not foreign", async () => {
    const viewer = await open(await buildForeignAnnotationPdf({ withAppearance: false }));

    expect(viewer.doc()?.annotations.some((a) => a.type === "square")).toBe(true);
    expect(await viewer.handle.canEmbedAnnotations()).toBe(true);
  });
});
