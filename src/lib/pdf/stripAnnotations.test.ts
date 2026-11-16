// @vitest-environment node
// pdf.js runs with its fake worker in Node; jsdom would make it try a real Worker.
import { readFileSync } from "node:fs";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { buildAnnotatedPdf, buildFormPdf } from "../../../tests/fixtures/xfdf/syntheticPdf";
import { createDisplayPdf, parsePdfJsRef } from "./stripAnnotations";

async function annotationIds(bytes: Uint8Array, password?: string): Promise<string[][]> {
  const task = getDocument({ data: bytes.slice(), password, verbosity: 0 });
  try {
    const document = await task.promise;
    const pages: string[][] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const items = (await (await document.getPage(number)).getAnnotations()) as { id: string }[];
      pages.push(items.map((item) => item.id));
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

describe("parsePdfJsRef", () => {
  it("parses generation 0 and other generations", () => {
    expect(parsePdfJsRef("12R")).toEqual({ objectNumber: 12, generationNumber: 0 });
    expect(parsePdfJsRef("12R3")).toEqual({ objectNumber: 12, generationNumber: 3 });
  });

  it("returns null for other strings", () => {
    expect(parsePdfJsRef("pdfjs_internal_id_1")).toBeNull();
    expect(parsePdfJsRef("0R")).toBeNull();
    expect(parsePdfJsRef("R")).toBeNull();
  });
});

describe("createDisplayPdf", () => {
  it("removes the listed annotations, including other generations, and keeps the rest", async () => {
    const { bytes, ids } = await buildAnnotatedPdf();
    const [before] = await annotationIds(bytes);
    const strip = [ids.circle, ids.ink, ids.popup, ids.square, "not-an-id"];
    const [after] = await annotationIds(await createDisplayPdf(bytes, undefined, strip));
    expect(ids.square).toMatch(/R3$/);
    expect(after).toEqual(before.filter((id) => !strip.includes(id)));
  });

  it("removes widgets from the page but keeps the AcroForm fields", async () => {
    const { bytes, ids } = await buildFormPdf();
    const widgetIds = Object.entries(ids)
      .filter(([key]) => key.startsWith("agree") || key.startsWith("choice"))
      .map(([, id]) => id);
    const output = await createDisplayPdf(bytes, undefined, widgetIds);
    const [after] = await annotationIds(output);
    expect(after.some((id) => widgetIds.includes(id))).toBe(false);
    expect(after).toHaveLength(7);
    const fieldNames = (await PDFDocument.load(output))
      .getForm()
      .getFields()
      .map((f) => f.getName());
    expect(fieldNames).toEqual(expect.arrayContaining(["agree", "choice", "person.name"]));
  });

  it("decrypts the encrypted fixture and writes an unencrypted file", async () => {
    const bytes = new Uint8Array(readFileSync("tests/fixtures/documents/encrypted.pdf"));
    const output = await createDisplayPdf(bytes, "test", []);
    const reloaded = await PDFDocument.load(output);
    expect(reloaded.isEncrypted).toBe(false);
    expect(reloaded.getPageCount()).toBe(2);
    expect(await annotationIds(output)).toEqual([[], []]);
  });

  it("strips annotations from an encrypted file", async () => {
    const { bytes, ids } = await buildFormPdf("secret");
    const output = await createDisplayPdf(bytes, "secret", [ids.signature]);
    const [after] = await annotationIds(output);
    expect(after).toHaveLength(9);
    expect(after).not.toContain(ids.signature);
  });

  it("strips from an indirect /Annots array and from every page listing the annotation", async () => {
    const document = await PDFDocument.create();
    const first = document.addPage([100, 100]);
    const second = document.addPage([100, 100]);
    const { context } = document;
    const square = context.register(
      context.obj({ Type: "Annot", Subtype: "Square", Rect: [0, 0, 10, 10] }),
    );
    const circle = context.register(
      context.obj({ Type: "Annot", Subtype: "Circle", Rect: [0, 0, 10, 10] }),
    );
    first.node.set(PDFName.of("Annots"), context.register(context.obj([square, circle])));
    second.node.set(PDFName.of("Annots"), context.obj([square]));
    const output = await createDisplayPdf(await document.save(), undefined, [
      `${square.objectNumber}R`,
    ]);
    expect(await annotationIds(output)).toEqual([[`${circle.objectNumber}R`], []]);
  });

  it("writes a file pdf-lib reloads without the stripped annotation", async () => {
    const { bytes, ids } = await buildAnnotatedPdf();
    const output = await createDisplayPdf(bytes, undefined, [ids.circle]);
    const reloaded = await PDFDocument.load(output);
    const annots = reloaded.getPages()[0].node.Annots()?.asArray().map(String) ?? [];
    expect(annots).not.toContain(`${ids.circle.replace("R", "")} 0 R`);
    expect(annots.length).toBeGreaterThan(10);
  });

  it("returns the input unchanged when there is nothing to strip and no password", async () => {
    const { bytes } = await buildAnnotatedPdf();
    expect(await createDisplayPdf(bytes, undefined, [])).toBe(bytes);
  });

  it("rejects a wrong password", async () => {
    const bytes = new Uint8Array(readFileSync("tests/fixtures/documents/encrypted.pdf"));
    await expect(createDisplayPdf(bytes, "wrong", [])).rejects.toThrow();
  });
});
