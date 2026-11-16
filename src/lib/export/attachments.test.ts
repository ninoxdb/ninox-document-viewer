// @vitest-environment node
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildSourcePdf, fileSource } from "../../../tests/fixtures/export/builders";
import { makeTestContext } from "../../../tests/fixtures/export/context";
import { attachmentsOf } from "../../../tests/fixtures/export/pdfjs";
import type { UserAttachment } from "../model/types";
import { addUserAttachments, claimsPdfA12, conformExistingAttachments } from "./attachments";
import type { PdfaPart } from "./exportContext";

function attachment(overrides: Partial<UserAttachment> = {}): UserAttachment {
  return {
    id: "a1",
    name: "data.csv",
    mimeType: "text/csv",
    description: "Data",
    relationship: "Source",
    sourceKey: "csv",
    createdAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

const CSV = fileSource("csv", new TextEncoder().encode("1,2"), "text/csv");

async function withAttachments(part: PdfaPart, attachments: UserAttachment[], extra = new Map()) {
  const { ctx, warnings } = await makeTestContext(part);
  ctx.model.attachments = attachments;
  await addUserAttachments(ctx, new Map([["csv", CSV], ...extra]));
  const bytes = await ctx.doc.save();
  return { ctx, warnings, bytes };
}

describe("claimsPdfA12", () => {
  it("recognizes PDF/A-1 and PDF/A-2 claims", async () => {
    expect(claimsPdfA12(await buildSourcePdf({ pdfa: "1B" }))).toBe(true);
    expect(claimsPdfA12(await buildSourcePdf({ pdfa: "2B" }))).toBe(true);
  });

  it("rejects PDF/A-3, plain PDFs and other files", async () => {
    expect(claimsPdfA12(await buildSourcePdf({ pdfa: "3B" }))).toBe(false);
    expect(claimsPdfA12(await buildSourcePdf())).toBe(false);
    expect(claimsPdfA12(new TextEncoder().encode('pdfaid:part="1"'))).toBe(false);
  });
});

describe("addUserAttachments", () => {
  it("embeds files with name, description, MIME type and relationship", async () => {
    const { bytes } = await withAttachments(undefined, [attachment()]);
    const [file] = await attachmentsOf(bytes);
    expect(file).toMatchObject({ filename: "data.csv", description: "Data" });
    const doc = await PDFDocument.load(bytes);
    const [saved] = doc.getAttachments();
    expect(saved).toMatchObject({ mimeType: "text/csv", afRelationship: "Source" });
    expect(doc.catalog.lookup(PDFName.of("AF"), PDFArray).size()).toBe(1);
  });

  it("falls back to the source MIME type and the current date", async () => {
    const { bytes } = await withAttachments(undefined, [
      attachment({ mimeType: "", createdAt: "bad" }),
    ]);
    const [saved] = (await PDFDocument.load(bytes)).getAttachments();
    expect(saved.mimeType).toBe("text/csv");
    expect(saved.modificationDate).toBeInstanceOf(Date);
  });

  it("uses application/octet-stream when no MIME type is known", async () => {
    const bin = fileSource("bin", new Uint8Array([1]), "");
    const { bytes } = await withAttachments(
      undefined,
      [attachment({ mimeType: "", sourceKey: "bin" })],
      new Map([["bin", bin]]),
    );
    const [saved] = (await PDFDocument.load(bytes)).getAttachments();
    expect(saved.mimeType).toBe("application/octet-stream");
  });

  it("warns about attachments without data", async () => {
    const { warnings, bytes } = await withAttachments(undefined, [
      attachment({ sourceKey: "missing" }),
    ]);
    expect(warnings.map((w) => w.code)).toEqual(["ATTACHMENT_MISSING"]);
    expect(await attachmentsOf(bytes)).toEqual([]);
  });

  it("drops all attachments for PDF/A-1", async () => {
    const { warnings, bytes } = await withAttachments(1, [attachment(), attachment({ id: "a2" })]);
    expect(warnings).toMatchObject([
      { code: "PDFA_ATTACHMENTS_DROPPED", message: expect.stringContaining("2 attachment") },
    ]);
    expect(await attachmentsOf(bytes)).toEqual([]);
  });

  it("keeps only PDF/A-1/2 files for PDF/A-2", async () => {
    const pdfa = fileSource("pdfa", await buildSourcePdf({ pdfa: "1B" }), "application/pdf");
    const { warnings, bytes } = await withAttachments(
      2,
      [attachment(), attachment({ id: "a2", name: "a.pdf", sourceKey: "pdfa" })],
      new Map([["pdfa", pdfa]]),
    );
    expect(warnings.map((w) => w.code)).toEqual(["PDFA_ATTACHMENTS_DROPPED"]);
    expect((await attachmentsOf(bytes)).map((a) => a.filename)).toEqual(["a.pdf"]);
  });

  it("does nothing without attachments", async () => {
    const { warnings } = await withAttachments(1, []);
    expect(warnings).toEqual([]);
  });
});

async function docWithExisting(
  files: { name: string; bytes: Uint8Array; relationship?: boolean }[],
) {
  const source = await PDFDocument.create();
  source.addPage();
  for (const file of files)
    await source.attach(file.bytes, file.name, { mimeType: "application/pdf" });
  const doc = await PDFDocument.load(await source.save());
  return doc;
}

describe("conformExistingAttachments", () => {
  it("leaves plain PDF output alone", async () => {
    const { ctx } = await makeTestContext();
    conformExistingAttachments(ctx);
    expect(ctx.doc.catalog.has(PDFName.of("Names"))).toBe(false);
  });

  it("removes all attachments for PDF/A-1", async () => {
    const { ctx, warnings } = await makeTestContext(1);
    ctx.doc = await docWithExisting([{ name: "a.pdf", bytes: await buildSourcePdf() }]);
    conformExistingAttachments(ctx);
    expect(ctx.doc.getAttachments()).toEqual([]);
    expect(warnings.map((w) => w.code)).toEqual(["PDFA_ATTACHMENTS_DROPPED"]);
  });

  it("removes attachment trees it cannot check", async () => {
    const { ctx, warnings } = await makeTestContext(3);
    ctx.doc = await docWithExisting([{ name: "a.pdf", bytes: await buildSourcePdf() }]);
    const names = ctx.doc.catalog.lookup(PDFName.of("Names"), PDFDict);
    names
      .lookup(PDFName.of("EmbeddedFiles"), PDFDict)
      .set(PDFName.of("Kids"), ctx.doc.context.obj([]));
    conformExistingAttachments(ctx);
    expect(names.has(PDFName.of("EmbeddedFiles"))).toBe(false);
    expect(warnings[0].message).toContain("could not be checked");
  });

  it("keeps only PDF/A-1/2 attachments for PDF/A-2", async () => {
    const { ctx, warnings } = await makeTestContext(2);
    ctx.doc = await docWithExisting([
      { name: "plain.pdf", bytes: await buildSourcePdf() },
      { name: "archive.pdf", bytes: await buildSourcePdf({ pdfa: "2B" }) },
    ]);
    conformExistingAttachments(ctx);
    expect(ctx.doc.getAttachments().map((a) => a.name)).toEqual(["archive.pdf"]);
    expect(warnings.map((w) => w.code)).toEqual(["PDFA_ATTACHMENTS_DROPPED"]);
  });

  it("adds what PDF/A-3 requires to existing attachments", async () => {
    const { ctx } = await makeTestContext(3);
    ctx.doc = await docWithExisting([{ name: "a.pdf", bytes: await buildSourcePdf() }]);
    const tree = ctx.doc.catalog
      .lookup(PDFName.of("Names"), PDFDict)
      .lookup(PDFName.of("EmbeddedFiles"), PDFDict);
    const entries = tree.lookup(PDFName.of("Names"), PDFArray);
    const spec = entries.lookup(1, PDFDict);
    spec.delete(PDFName.of("AFRelationship"));
    const stream = spec.lookup(PDFName.of("EF"), PDFDict).lookup(PDFName.of("F"), PDFStream);
    stream.dict.delete(PDFName.of("Subtype"));
    stream.dict.delete(PDFName.of("Params"));
    ctx.doc.catalog.delete(PDFName.of("AF"));

    conformExistingAttachments(ctx);
    conformExistingAttachments(ctx);

    expect(spec.get(PDFName.of("AFRelationship"))).toBe(PDFName.of("Unspecified"));
    expect(stream.dict.get(PDFName.of("Subtype"))).toBe(PDFName.of("application/octet-stream"));
    expect(stream.dict.lookup(PDFName.of("Params"), PDFDict).has(PDFName.of("ModDate"))).toBe(true);
    expect(ctx.doc.catalog.lookup(PDFName.of("AF"), PDFArray).size()).toBe(1);
  });

  it("drops entries without embedded file and skips direct specs for /AF", async () => {
    const { ctx } = await makeTestContext(3);
    ctx.doc = await docWithExisting([{ name: "a.pdf", bytes: await buildSourcePdf() }]);
    const tree = ctx.doc.catalog
      .lookup(PDFName.of("Names"), PDFDict)
      .lookup(PDFName.of("EmbeddedFiles"), PDFDict);
    const entries = tree.lookup(PDFName.of("Names"), PDFArray);
    const spec = entries.lookup(1, PDFDict);
    entries.set(1, spec.clone());
    entries.push(ctx.doc.context.obj("broken"));
    entries.push(ctx.doc.context.obj({}));
    ctx.doc.catalog.delete(PDFName.of("AF"));

    conformExistingAttachments(ctx);

    expect(entries.size()).toBe(2);
    expect(ctx.doc.catalog.has(PDFName.of("AF"))).toBe(false);
  });

  it("does nothing when the document has no embedded files or an empty tree", async () => {
    const { ctx } = await makeTestContext(3);
    ctx.doc.catalog.set(PDFName.of("Names"), ctx.doc.context.obj({ EmbeddedFiles: {} }));
    conformExistingAttachments(ctx);
    expect(ctx.doc.catalog.has(PDFName.of("AF"))).toBe(false);
  });
});
