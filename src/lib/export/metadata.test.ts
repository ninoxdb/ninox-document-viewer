// @vitest-environment node
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildSourcePdf } from "../../../tests/fixtures/export/builders";
import { makeExportOptions } from "../../../tests/fixtures/factories";
import { dropPdfAClaim, PRODUCER, usesObjectStreams, writeHeader, writeInfo } from "./metadata";

describe("writeInfo", () => {
  it("writes title, author, producer and dates", async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const now = new Date("2026-03-01T12:00:00Z");
    writeInfo(doc, makeExportOptions({ title: "T", author: "A" }), now);
    expect(doc.getTitle()).toBe("T");
    expect(doc.getAuthor()).toBe("A");
    expect(doc.getProducer()).toBe(PRODUCER);
    expect(doc.getCreator()).toBe(PRODUCER);
    expect(doc.getCreationDate()).toEqual(now);
    expect(doc.getModificationDate()).toEqual(now);
  });

  it("keeps the original creation date and skips empty title and author", async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const created = new Date("2020-01-01T00:00:00Z");
    doc.setCreationDate(created);
    doc.setTitle("Original");
    writeInfo(doc, makeExportOptions({ title: " ", author: "" }), new Date());
    expect(doc.getCreationDate()).toEqual(created);
    expect(doc.getTitle()).toBe("Original");
    expect(doc.getAuthor()).toBeUndefined();
  });
});

describe("writeHeader", () => {
  it("writes numeric versions and ignores PDF/A versions", async () => {
    const doc = await PDFDocument.create();
    writeHeader(doc, "2.0");
    expect(doc.context.header.getVersionString()).toBe("2.0");
    writeHeader(doc, "PDF/A-2b");
    expect(doc.context.header.getVersionString()).toBe("2.0");
  });
});

describe("usesObjectStreams", () => {
  it("is off for PDF 1.4 and PDF/A-1", () => {
    expect(usesObjectStreams("1.4")).toBe(false);
    expect(usesObjectStreams("PDF/A-1b")).toBe(false);
    expect(usesObjectStreams("1.5")).toBe(true);
    expect(usesObjectStreams("PDF/A-3b")).toBe(true);
  });
});

describe("dropPdfAClaim", () => {
  it("removes pdfaid properties from the XMP", async () => {
    const doc = await PDFDocument.load(await buildSourcePdf({ pdfa: "2B" }));
    expect(dropPdfAClaim(doc)).toBe(true);
    const bytes = await doc.save();
    expect(new TextDecoder("latin1").decode(bytes)).not.toMatch(/pdfaid:(part|conformance)/);
  });

  it("removes element-style claims", async () => {
    const doc = await PDFDocument.create();
    const xml =
      "<x:xmpmeta><rdf:Description><pdfaid:part>1</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description></x:xmpmeta>";
    doc.catalog.set(
      PDFName.of("Metadata"),
      doc.context.register(doc.context.flateStream(xml, { Type: "Metadata" })),
    );
    expect(dropPdfAClaim(doc)).toBe(true);
    expect(new TextDecoder("latin1").decode(await doc.save())).not.toContain("pdfaid:part");
  });

  it("returns false without metadata, without claim or for undecodable streams", async () => {
    const doc = await PDFDocument.create();
    expect(dropPdfAClaim(doc)).toBe(false);
    doc.catalog.set(PDFName.of("Metadata"), doc.context.obj({}));
    expect(dropPdfAClaim(doc)).toBe(false);
    doc.catalog.set(PDFName.of("Metadata"), doc.context.register(doc.context.obj({})));
    expect(dropPdfAClaim(doc)).toBe(false);
    doc.catalog.set(PDFName.of("Metadata"), doc.context.register(doc.context.stream("<x/>")));
    expect(dropPdfAClaim(doc)).toBe(false);
    doc.catalog.set(
      PDFName.of("Metadata"),
      doc.context.register(doc.context.stream("xx", { Filter: "FlateDecode" })),
    );
    expect(dropPdfAClaim(doc)).toBe(false);
  });
});
