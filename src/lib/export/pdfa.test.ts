// @vitest-environment node
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
} from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../tests/fixtures/export/context";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import { applyPdfA } from "./pdfa";

async function pdfaContext(part: 1 | 2 | 3) {
  const { ctx, warnings } = await makeTestContext(part);
  const { context } = ctx.doc;
  const page = ctx.outputPages[0].page;
  const ap = context.register(context.stream("", { Subtype: "Form", BBox: [0, 0, 1, 1] }));
  const annots = [
    {
      Subtype: "Polygon",
      Vertices: [0, 0, 10, 0, 5, 5],
      IC: [1, 0, 0],
      F: 2,
      CA: 0.5,
      AP: { N: ap, D: ap, R: ap },
    },
    { Subtype: "PolyLine", Vertices: [0, 0, 10, 0], AP: { N: ap } },
    { Subtype: "Sound", AP: { N: ap } },
    { Subtype: "FileAttachment", AP: { N: ap } },
    { Subtype: "Square", F: 32 },
    { Subtype: "Popup" },
    { Subtype: "Link" },
  ].map((dict) => context.register(context.obj(dict as never)));
  page.node.set(PDFName.of("Annots"), context.obj([...annots, context.register(context.obj({}))]));
  return { ctx, warnings };
}

function xmp(doc: PDFDocument): string {
  const stream = doc.context.lookup(doc.catalog.get(PDFName.of("Metadata"))) as PDFRawStream;
  return new TextDecoder().decode(decodePDFRawStream(stream).decode());
}

describe("applyPdfA", () => {
  it("does nothing for plain PDF", async () => {
    const { ctx } = await makeTestContext();
    applyPdfA(ctx);
    expect(ctx.doc.catalog.has(PDFName.of("OutputIntents"))).toBe(false);
  });

  it.each([1, 2, 3] as const)("adds output intent and XMP for PDF/A-%sb", async (part) => {
    const { ctx } = await makeTestContext(part);
    applyPdfA(ctx);
    const bytes = await ctx.doc.save({ useObjectStreams: false });
    const doc = await PDFDocument.load(bytes);
    expect(xmp(doc)).toMatch(new RegExp(`pdfaid:part(>|=")${part}`));
    expect(doc.catalog.lookup(PDFName.of("OutputIntents"), PDFArray).size()).toBe(1);
    expect(new TextDecoder().decode(bytes.subarray(0, 8))).toBe(
      part === 1 ? "%PDF-1.4" : "%PDF-1.7",
    );
  });

  it("makes annotations printable and visible and keeps only normal appearances", async () => {
    const { ctx } = await pdfaContext(2);
    applyPdfA(ctx);
    const dicts = annotDicts(ctx.doc, 0);
    expect(dicts.map(subtypeOf)).toEqual([
      "Polygon",
      "PolyLine",
      "FileAttachment",
      "Square",
      "Popup",
      "Link",
    ]);
    expect(
      dicts.every((d) => (d.lookup(PDFName.of("F"), PDFNumber).asNumber() & 0b100100110) === 4),
    ).toBe(true);
    const ap = dicts[0].lookup(PDFName.of("AP"), PDFDict);
    expect(ap.keys().map(String)).toEqual(["/N"]);
    expect(dicts[0].lookup(PDFName.of("CA"), PDFNumber).asNumber()).toBe(0.5);
  });

  it("writes polygons as ink and forces opacity for PDF/A-1", async () => {
    const { ctx, warnings } = await pdfaContext(1);
    applyPdfA(ctx);
    const dicts = annotDicts(ctx.doc, 0);
    expect(dicts.map(subtypeOf)).toEqual(["Ink", "Ink", "Square", "Popup", "Link"]);
    expect(dicts[0].lookup(PDFName.of("InkList"))?.toString()).toBe("[ [ 0 0 10 0 5 5 0 0 ] ]");
    expect(dicts[1].lookup(PDFName.of("InkList"))?.toString()).toBe("[ [ 0 0 10 0 ] ]");
    expect(dicts[0].has(PDFName.of("IC"))).toBe(false);
    expect(dicts[0].lookup(PDFName.of("CA"), PDFNumber).asNumber()).toBe(1);
    expect(warnings.map((w) => w.code)).toEqual([
      "PDFA1_POLYGON_AS_INK",
      "PDFA_ANNOTATIONS_REMOVED",
      "PDFA1_TRANSPARENCY",
      "PDFA_SOURCE_ANNOTATION_APPEARANCE",
    ]);
  });

  it("converts polygons without vertices", async () => {
    const { ctx } = await makeTestContext(1);
    const { context } = ctx.doc;
    ctx.outputPages[0].page.node.set(
      PDFName.of("Annots"),
      context.obj([context.register(context.obj({ Subtype: "Polygon" }))]),
    );
    applyPdfA(ctx);
    expect(annotDicts(ctx.doc, 0)[0].lookup(PDFName.of("InkList"))?.toString()).toBe("[ [ ] ]");
  });

  it("removes forbidden actions, rendering hints and warns about layers", async () => {
    const { ctx, warnings } = await makeTestContext(1);
    const { context } = ctx.doc;
    ctx.doc.catalog.set(PDFName.of("OpenAction"), context.obj({ S: "JavaScript" }));
    ctx.doc.catalog.set(PDFName.of("NeedsRendering"), context.obj(true));
    ctx.doc.catalog.set(PDFName.of("OCProperties"), context.obj({}));
    applyPdfA(ctx);
    expect(ctx.doc.catalog.has(PDFName.of("OpenAction"))).toBe(false);
    expect(ctx.doc.catalog.has(PDFName.of("NeedsRendering"))).toBe(false);
    expect(warnings.map((w) => w.code)).toEqual([
      "PDFA_ACTIONS_REMOVED",
      "PDFA_SOURCE_OPTIONAL_CONTENT",
    ]);
  });

  it("reports source content problems", async () => {
    const { ctx, warnings } = await makeTestContext(2);
    const { context } = ctx.doc;
    ctx.outputPages[0].page.node.setFontDictionary(
      PDFName.of("F"),
      context.register(context.obj({ Subtype: "Type1", BaseFont: "Helvetica" })),
    );
    applyPdfA(ctx);
    expect(warnings.map((w) => w.code)).toEqual(["PDFA_SOURCE_FONT_NOT_EMBEDDED"]);
  });
});
