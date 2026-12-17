// @vitest-environment node
import { PDFDocument, PDFName, PDFNumber, PDFStream } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../tests/fixtures/export/context";
import { everyAnnotation } from "../../../tests/fixtures/export/builders";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import { annotationsOf } from "../../../tests/fixtures/export/pdfjs";
import { makeAnnotation, makeInk, makePage, makeSquare } from "../../../tests/fixtures/factories";
import type { FreeTextAnnotation, ReviewStatus, StampAnnotation } from "../model/types";
import { importPageAnnotations } from "../pdf/importAnnotations";
import { writeAnnotations } from "./annotationWriter";

async function written(
  annotations: ReturnType<typeof everyAnnotation>,
  withThreads = true,
  pdfaPart?: 1 | 2,
) {
  const { ctx, warnings } = await makeTestContext(pdfaPart);
  ctx.model.annotations = annotations;
  await writeAnnotations(ctx, withThreads);
  const bytes = await ctx.doc.save({ updateFieldAppearances: false });
  return { bytes, warnings, doc: await PDFDocument.load(bytes) };
}

describe("writeAnnotations", () => {
  it("writes every annotation type with an appearance stream", async () => {
    const annotations = everyAnnotation("page-1");
    const { bytes, warnings } = await written(annotations, false);

    const annots = await annotationsOf(bytes);
    expect(annots.map((a) => a.subtype)).toEqual([
      "Highlight",
      "Underline",
      "StrikeOut",
      "Squiggly",
      "Ink",
      ...Array<string>(10).fill("Line"),
      "Square",
      "Circle",
      "Polygon",
      "PolyLine",
      "FreeText",
      "FreeText",
      "FreeText",
      ...Array<string>(7).fill("Text"),
      "Stamp",
      "Stamp",
      "Stamp",
      "Stamp",
    ]);
    expect(annots.every((a) => a.hasAppearance)).toBe(true);
    expect(warnings).toEqual([]);
  });

  it("writes identity, author, comment, colour and print flag", async () => {
    const square = makeSquare({
      id: "sq-1",
      pageId: "page-1",
      author: "Jane",
      contents: "Check this",
      color: "#FF0000",
      subject: "Box",
    });
    const { bytes, doc } = await written([square]);

    const [annot] = await annotationsOf(bytes);
    expect(annot.rect).toEqual([100, 100, 200, 150]);
    expect(Array.from(annot.color ?? [])).toEqual([255, 0, 0]);
    expect(annot.contentsObj?.str).toBe("Check this");
    expect(annot.titleObj?.str).toBe("Jane");
    expect(annot.annotationFlags).toBe(4);
    const [dict] = annotDicts(doc, 0);
    expect(dict.lookup(PDFName.of("NM"))?.toString()).toContain("FEFF");
    expect(dict.has(PDFName.of("M"))).toBe(true);
    expect(dict.has(PDFName.of("CreationDate"))).toBe(true);
  });

  it("skips invalid dates and sets the locked flag", async () => {
    const square = makeSquare({
      pageId: "page-1",
      createdAt: "not a date",
      modifiedAt: "also not",
      locked: true,
    });
    const { doc } = await written([square]);
    const [dict] = annotDicts(doc, 0);
    expect(dict.has(PDFName.of("M"))).toBe(false);
    expect(dict.lookup(PDFName.of("F"), PDFNumber).asNumber()).toBe(4 | 128);
  });

  it("writes opacity as /CA and in the appearance", async () => {
    const { doc } = await written([makeSquare({ pageId: "page-1", opacity: 0.4 })]);
    const [dict] = annotDicts(doc, 0);
    expect(dict.lookup(PDFName.of("CA"), PDFNumber).asNumber()).toBe(0.4);
    const ap = dict.lookup(PDFName.of("AP")) as never as { lookup(n: PDFName): PDFStream };
    expect(ap.lookup(PDFName.of("N")).dict.has(PDFName.of("Resources"))).toBe(true);
  });

  it("forces opacity to 1 for PDF/A-1 and warns", async () => {
    const { doc, warnings } = await written(
      [makeSquare({ pageId: "page-1", opacity: 0.4 })],
      true,
      1,
    );
    expect(annotDicts(doc, 0)[0].lookup(PDFName.of("CA"), PDFNumber).asNumber()).toBe(1);
    expect(warnings.map((w) => w.code)).toEqual(["PDFA1_TRANSPARENCY"]);
  });

  it("treats non-finite opacity as opaque", async () => {
    const { doc } = await written([makeSquare({ pageId: "page-1", opacity: Number.NaN })]);
    expect(annotDicts(doc, 0)[0].lookup(PDFName.of("CA"), PDFNumber).asNumber()).toBe(1);
  });

  it("writes replies and review status as /IRT text annotations", async () => {
    const ink = makeInk({
      pageId: "page-1",
      status: "completed",
      replies: [{ id: "r1", author: "Bob", contents: "Agreed", createdAt: "2026-01-02T00:00:00Z" }],
    });
    const { bytes } = await written([ink]);

    const annots = await annotationsOf(bytes);
    const [parent, status, reply] = annots;
    expect(status.subtype).toBe("Text");
    expect(status.inReplyTo).toBe(parent.id);
    expect(status.contentsObj?.str).toBe("Completed set by Test User");
    expect(reply.inReplyTo).toBe(parent.id);
    expect(reply.replyType).toBe("R");
    expect(reply.titleObj?.str).toBe("Bob");
    expect(reply.contentsObj?.str).toBe("Agreed");
  });

  it.each<ReviewStatus>(["accepted", "rejected", "cancelled", "completed"])(
    "keeps review status %s through export and re-import",
    async (status) => {
      const { bytes, doc } = await written([makeInk({ pageId: "page-1", status })]);
      expect(annotDicts(doc, 0)[1].lookup(PDFName.of("StateModel"))?.toString()).toBe("(Review)");
      const { annotations } = importPageAnnotations(
        await annotationsOf(bytes),
        "page-1",
        makePage(),
      );
      expect(annotations[0].status).toBe(status);
    },
  );

  it("omits threads when asked to", async () => {
    const ink = makeInk({ pageId: "page-1", status: "accepted" });
    const { bytes } = await written([ink], false);
    expect(await annotationsOf(bytes)).toHaveLength(1);
  });

  it("skips annotations of pages that are not exported", async () => {
    const { bytes } = await written([makeSquare({ pageId: "elsewhere" })]);
    expect(await annotationsOf(bytes)).toHaveLength(0);
  });

  it("skips image stamps it cannot embed and warns", async () => {
    const stamp = makeAnnotation<StampAnnotation>({
      type: "stamp",
      pageId: "page-1",
      appearance: { kind: "image", dataUrl: "data:image/webp;base64,UklGRg==" },
      isSignature: false,
      rotation: 0,
    });
    const { bytes, warnings } = await written([stamp]);
    expect(await annotationsOf(bytes)).toHaveLength(0);
    expect(warnings).toMatchObject([{ code: "STAMP_IMAGE_UNSUPPORTED", pageIndex: 0 }]);
  });

  it("writes /C for free text only when it has a border", async () => {
    const freeTexts = everyAnnotation("page-1").filter((a) => a.type === "freetext");
    const withBorder = freeTexts.find((a) => a.borderWidth > 0) as FreeTextAnnotation;
    const withoutBorder = freeTexts.find((a) => a.borderWidth === 0) as FreeTextAnnotation;
    const { doc } = await written([withBorder, withoutBorder]);
    const dicts = annotDicts(doc, 0);
    expect(dicts.map(subtypeOf)).toEqual(["FreeText", "FreeText"]);
    expect(dicts.map((d) => d.has(PDFName.of("C")))).toEqual([true, false]);
  });

  it("writes the free text box text as /Contents", async () => {
    const freeText = everyAnnotation("page-1").find(
      (a) => a.type === "freetext",
    ) as FreeTextAnnotation;
    const { doc } = await written([{ ...freeText, text: "Box text", contents: "" }]);
    const contents = annotDicts(doc, 0)[0].lookup(PDFName.of("Contents"));
    expect(
      contents && "decodeText" in contents
        ? (contents as { decodeText(): string }).decodeText()
        : null,
    ).toBe("Box text");
  });
});
