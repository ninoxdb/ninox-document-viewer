// @vitest-environment node
import { PDFArray, PDFDocument, PDFName, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildAnnotatedPdf, loadedSource } from "../../../tests/fixtures/export/builders";
import { annotDicts, arrayOf, subtypeOf } from "../../../tests/fixtures/export/inspect";
import { prepareForeignSource, relinkCopiedPage } from "./foreign";

async function annotated() {
  return PDFDocument.load((await buildAnnotatedPdf()).bytes);
}

describe("prepareForeignSource", () => {
  it("drops page references from annotations and numbers link targets", async () => {
    const doc = await annotated();
    const [square] = annotDicts(doc, 0);
    square.set(PDFName.of("P"), doc.getPage(0).ref);
    doc.getPage(0).node.set(PDFName.of("B"), doc.context.obj([]));

    prepareForeignSource(loadedSource(doc, { isPrimary: false }));

    expect(square.has(PDFName.of("P"))).toBe(false);
    expect(doc.getPage(0).node.has(PDFName.of("B"))).toBe(false);
    const link = annotDicts(doc, 0).find((a) => subtypeOf(a) === "Link");
    expect(arrayOf(link as never, "Dest")?.get(0)).toEqual(PDFNumber.of(1));
  });

  it("removes destinations that cannot be resolved", async () => {
    const doc = await annotated();
    const link = annotDicts(doc, 0).find((a) => subtypeOf(a) === "Link");
    link?.set(PDFName.of("Dest"), PDFString.of("unknown"));
    prepareForeignSource(loadedSource(doc, { isPrimary: false }));
    expect(link?.has(PDFName.of("Dest"))).toBe(false);
  });

  it("skips direct annotation objects", async () => {
    const doc = await annotated();
    doc
      .getPage(1)
      .node.set(PDFName.of("Annots"), doc.context.obj([doc.context.obj({ Subtype: "Link" })]));
    expect(() => prepareForeignSource(loadedSource(doc, { isPrimary: false }))).not.toThrow();
  });
});

describe("relinkCopiedPage", () => {
  it("points numbered links at output pages and removes unresolved ones", async () => {
    const doc = await annotated();
    prepareForeignSource(loadedSource(doc, { isPrimary: false }));
    const target = doc.getPage(1).ref;

    relinkCopiedPage(doc.getPage(0), (index) => (index === 1 ? target : undefined));
    const link = annotDicts(doc, 0).find((a) => subtypeOf(a) === "Link");
    expect((arrayOf(link as never, "Dest") as PDFArray).get(0)).toBe(target);

    const again = await annotated();
    prepareForeignSource(loadedSource(again, { isPrimary: false }));
    relinkCopiedPage(again.getPage(0), () => undefined);
    expect(annotDicts(again, 0).some((a) => subtypeOf(a) === "Link")).toBe(false);
  });
});
