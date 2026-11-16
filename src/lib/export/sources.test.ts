// @vitest-environment node
import { PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildSourcePdf, pdfPage } from "../../../tests/fixtures/export/builders";
import { makeModel, makePage, makeSource } from "../../../tests/fixtures/factories";
import { loadPdfSources, primarySourceKey, requireSource } from "./sources";
import type { ExportWarning } from "./types";

async function encryptedPdf(userPassword: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await buildSourcePdf());
  doc.encrypt({ userPassword, ownerPassword: "owner-secret" });
  return doc.save();
}

describe("primarySourceKey", () => {
  it("returns the source of the first PDF page", () => {
    const model = makeModel({
      pages: [
        makePage({ source: { kind: "blank" } }),
        pdfPage("a", "second", 0),
        pdfPage("b", "main", 0),
      ],
    });
    expect(primarySourceKey(model)).toBe("second");
  });

  it("returns undefined for image documents", () => {
    expect(
      primarySourceKey(
        makeModel({ pages: [makePage({ source: { kind: "image", sourceKey: "img" } })] }),
      ),
    ).toBeUndefined();
  });
});

describe("requireSource", () => {
  it("returns registered sources and throws SOURCE_MISSING otherwise", () => {
    const source = makeSource(new Uint8Array());
    expect(requireSource(new Map([["main", source]]), "main")).toBe(source);
    expect(() => requireSource(new Map(), "main")).toThrow(
      expect.objectContaining({ code: "SOURCE_MISSING" }),
    );
  });
});

describe("loadPdfSources", () => {
  it("loads the primary source and the sources of selected pages", async () => {
    const bytes = await buildSourcePdf();
    const model = makeModel({
      pages: [pdfPage("a", "main", 0), pdfPage("b", "other", 0), pdfPage("c", "unused", 0)],
    });
    const sources = new Map([
      ["main", makeSource(bytes, { importedIds: ["5R", "7R2"] })],
      ["other", makeSource(bytes, { key: "other" })],
    ]);

    const loaded = await loadPdfSources(model, sources, [1], () => undefined);

    expect([...loaded.keys()]).toEqual(["main", "other"]);
    expect(loaded.get("main")?.isPrimary).toBe(true);
    expect(loaded.get("other")?.isPrimary).toBe(false);
    expect([...(loaded.get("main")?.importedRefs ?? [])]).toEqual([PDFRef.of(5), PDFRef.of(7, 2)]);
  });

  it("warns about imported ids that are not references", async () => {
    const warnings: ExportWarning[] = [];
    const model = makeModel({ pages: [pdfPage("a", "main", 0)] });
    const sources = new Map([
      ["main", makeSource(await buildSourcePdf(), { importedIds: ["inline-1"] })],
    ]);

    await loadPdfSources(model, sources, [0], (w) => warnings.push(w));

    expect(warnings.map((w) => w.code)).toEqual(["IMPORTED_ID_UNKNOWN"]);
  });

  it("opens encrypted sources with their password", async () => {
    const model = makeModel({ pages: [pdfPage("a", "main", 0)] });
    const sources = new Map([
      ["main", makeSource(await encryptedPdf("fixture-pw"), { password: "fixture-pw" })],
    ]);

    const loaded = await loadPdfSources(model, sources, [0], () => undefined);

    expect(loaded.get("main")?.doc.getPageCount()).toBe(2);
    expect(loaded.get("main")?.doc.isEncrypted).toBe(false);
  });

  it("opens files encrypted with an empty user password without a password", async () => {
    const model = makeModel({ pages: [pdfPage("a", "main", 0)] });
    const sources = new Map([["main", makeSource(await encryptedPdf(""))]]);
    const loaded = await loadPdfSources(model, sources, [0], () => undefined);
    expect(loaded.get("main")?.doc.getPageCount()).toBe(2);
  });

  it("throws SOURCE_PASSWORD for a wrong or missing password", async () => {
    const model = makeModel({ pages: [pdfPage("a", "main", 0)] });
    const bytes = await encryptedPdf("fixture-pw");
    await expect(
      loadPdfSources(
        model,
        new Map([["main", makeSource(bytes, { password: "wrong" })]]),
        [0],
        () => undefined,
      ),
    ).rejects.toMatchObject({ code: "SOURCE_PASSWORD" });
    await expect(
      loadPdfSources(model, new Map([["main", makeSource(bytes)]]), [0], () => undefined),
    ).rejects.toMatchObject({ code: "SOURCE_PASSWORD" });
  });

  it("throws SOURCE_INVALID for unreadable files", async () => {
    const model = makeModel({ pages: [pdfPage("a", "main", 0)] });
    const sources = new Map([["main", makeSource(new TextEncoder().encode("not a pdf"))]]);
    await expect(loadPdfSources(model, sources, [0], () => undefined)).rejects.toMatchObject({
      code: "SOURCE_INVALID",
    });
  });
});
