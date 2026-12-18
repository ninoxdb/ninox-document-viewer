// @vitest-environment node
import { readFileSync } from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it, vi } from "vitest";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { AnnotationType } from "pdfjs-dist/legacy/build/pdf.mjs";
import { buildAnnotatedPdf, buildSourcePdf } from "../../../tests/fixtures/export/builders";
import { makeModel, makePage, makeSource, makeSquare } from "../../../tests/fixtures/factories";
import { exifPayload, ORIENTATION_TAG, segment } from "../../../tests/fixtures/jpeg";
import { closePdfNode, openPdfNode } from "../pdf/pdfjs.node";
import { decodeImageForPdf } from "../thumbnail/renderThumbnail";
import { ThumbnailTooLargeError } from "../thumbnail/errors";
import { canEmbedAnnotations, hostPdfRequest } from "./export";
import { loadPdf, type PdfOpener } from "./loadPdf";
import { glyphOffsets, readEmbeddedFiles, readPageText } from "./pdfExtras";
import { quadsForRange } from "./textGeometry";
import { readXfdf, xfdfMayDuplicate } from "./xfdf";
import { makeAnnotation } from "../../../tests/fixtures/factories";
import type { StampAnnotation } from "../model/types";
import { mergeXfdf } from "./xfdf";
import { XfdfParseError } from "../xfdf/parseXfdf";

describe("loadPdf", () => {
  it("returns warnings instead of logging when details cannot be read", async () => {
    const real = await buildSourcePdf();
    // pdf.js opens the real file; pdf-lib gets bytes it cannot parse.
    const opener: PdfOpener = { open: () => openPdfNode(real), close: closePdfNode };
    const loaded = await loadPdf({ bytes: new Uint8Array([1, 2, 3]), name: "x.pdf" }, opener, {
      password: "",
    });
    expect(loaded.warnings.map((w) => w.code)).toEqual(["ANNOTATION_DETAILS", "DISPLAY_COPY"]);
    expect(loaded.warnings[0].cause).toBeInstanceOf(Error);
    expect(loaded.source.stableIds).toBe(false);
    await closePdfNode(loaded.display);
  });

  it("reports progress for files with more than one batch of pages", async () => {
    const bytes = await buildSourcePdf({ sizes: Array.from({ length: 20 }, () => [100, 100]) });
    const progress = vi.fn();
    const loaded = await loadPdf(
      { bytes, name: "long.pdf" },
      { open: (b, p) => openPdfNode(b, p), close: closePdfNode },
      { onProgress: progress },
    );
    expect(loaded.content.pages).toHaveLength(20);
    expect(progress.mock.calls).toEqual([
      [16, 20],
      [20, 20],
    ]);
    await closePdfNode(loaded.display);
  });
});

describe("loadPdf with pdf.js answers that fail or carry files", () => {
  /** Wraps a pdf.js object, overriding some members and binding the rest to the real object. */
  const wrap = <T extends object>(target: T, overrides: Record<string, unknown>): T =>
    new Proxy(target, {
      get(t, key) {
        if (typeof key === "string" && key in overrides) return overrides[key];
        const value = Reflect.get(t, key, t) as unknown;
        return typeof value === "function"
          ? (value as (...a: unknown[]) => unknown).bind(t)
          : value;
      },
    });

  it("reads file attachment annotations as page files and survives failing metadata calls", async () => {
    const { bytes } = await buildAnnotatedPdf();
    const file = {
      filename: "notes.txt",
      content: new Uint8Array([104, 105]),
      description: "Notes",
    };
    const opener: PdfOpener = {
      async open(b, p) {
        const real = await openPdfNode(b, p);
        return wrap(real, {
          getMetadata: () => Promise.reject(new Error("no metadata")),
          getPermissions: () => Promise.reject(new Error("no permissions")),
          getPage: async (n: number) => {
            const page = await real.getPage(n);
            return wrap(page, {
              getAnnotations: async (...args: Parameters<typeof page.getAnnotations>) => [
                ...(await page.getAnnotations(...args)),
                ...(n === 1 ? [{ annotationType: AnnotationType.FILEATTACHMENT, file }] : []),
              ],
            });
          },
        });
      },
      close: closePdfNode,
    };
    const loaded = await loadPdf({ bytes, name: "annotated.pdf" }, opener, {});
    expect(loaded.warnings).toEqual([]);
    expect(loaded.content.annotations.length).toBeGreaterThan(0);
    expect(loaded.pageFiles).toEqual([
      { pageIndex: 0, name: "notes.txt", description: "Notes", bytes: file.content },
    ]);
    const files = await readEmbeddedFiles(loaded.display, "k", loaded.pageFiles);
    expect(files.at(-1)).toEqual({
      key: "k:page-file:0",
      name: "notes.txt",
      description: "Notes",
      bytes: file.content,
      pageIndex: 0,
    });
    await closePdfNode(loaded.display);
  });
});

describe("loadPdf with foreign annotations", () => {
  it("lists annotations whose appearance the writer would not reproduce", async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([200, 200]);
    const appearance = pdf.context.register(
      pdf.context.stream("0 0 1 rg 0 0 40 40 re f", {
        Type: "XObject",
        Subtype: "Form",
        BBox: [0, 0, 40, 40],
      }),
    );
    const annotation = pdf.context.register(
      pdf.context.obj({
        Type: "Annot",
        Subtype: "Square",
        Rect: [10, 10, 50, 50],
        NM: "foreign-square",
        AP: { N: appearance },
        VendorExtra: true,
      }),
    );
    page.node.set(PDFName.of("Annots"), pdf.context.obj([annotation]));
    const loaded = await loadPdf(
      { bytes: await pdf.save(), name: "foreign.pdf" },
      { open: (b, p) => openPdfNode(b, p), close: closePdfNode },
    );
    expect(loaded.foreignIds).toEqual([loaded.content.annotations[0].id]);
    await closePdfNode(loaded.display);
  });
});

describe("xfdf helpers", () => {
  const page = makePage({ id: "p" });
  const model = makeModel({ pages: [page] });
  const xfdf = `<xfdf xmlns="http://ns.adobe.com/xfdf/"><annots><square page="0" rect="0,0,10,10" name="a"/><square page="0" rect="0,0,10,10" name="burned"/></annots><delete><id>gone</id></delete></xfdf>`;

  it("drops burned stamps and merges by name", () => {
    const imported = readXfdf(model, xfdf, new Set(["burned"]));
    expect(imported.annotations.map((a) => a.id)).toEqual(["a"]);
    const merged = mergeXfdf(
      {
        ...model,
        annotations: [
          makeSquare({ id: "a", pageId: "p" }),
          makeSquare({ id: "gone", pageId: "p" }),
        ],
      },
      imported,
    );
    expect(merged.annotations.map((a) => a.id)).toEqual(["a"]);
    expect(readXfdf(model, xfdf, undefined).annotations).toHaveLength(2);
  });

  it("rejects deeply nested XFDF with XfdfParseError in the viewer's and the core's import", () => {
    const deep = `<xfdf>${"<a>".repeat(200_000)}${"</a>".repeat(200_000)}</xfdf>`;
    expect(() => readXfdf(model, deep, undefined)).toThrow(XfdfParseError);
  });

  it("tells when embedding could duplicate an annotation", () => {
    const imported = readXfdf(model, xfdf, undefined);
    const source = makeSource(new Uint8Array());
    expect(xfdfMayDuplicate(imported, undefined)).toBe(false);
    expect(xfdfMayDuplicate(imported, source)).toBe(false);
    expect(xfdfMayDuplicate(imported, { ...source, unnamedSkipped: true })).toBe(true);
    expect(xfdfMayDuplicate(imported, { ...source, skippedNames: ["gone"] })).toBe(true);
    expect(xfdfMayDuplicate(imported, { ...source, unnamedIds: ["a"] })).toBe(false);
    expect(xfdfMayDuplicate(imported, { ...source, unnamedIds: ["other"] })).toBe(true);
  });
});

describe("host export helpers", () => {
  const stamp = makeAnnotation<StampAnnotation>({
    type: "stamp",
    id: "st",
    appearance: { kind: "text", label: "OK", color: "#000000" },
    isSignature: false,
    rotation: 0,
  });

  it("burns only stamps into an image", () => {
    const image = makeModel({
      kind: "image",
      annotations: [stamp, makeSquare()],
      layerVisibility: { s: { a: false } },
    });
    const request = hostPdfRequest(image, undefined, "burnStamps", null);
    expect(request.options.annotations).toBe("flatten");
    expect(request.model.annotations).toEqual([stamp]);
    expect(request.model.layerVisibility).toEqual({});
    expect(hostPdfRequest(image, undefined, "include", null).model.annotations).toHaveLength(2);
  });

  it("checks whether annotations can be embedded", async () => {
    const bytes = await buildSourcePdf({ sizes: [[100, 100]] });
    const page = makePage({ source: { kind: "pdf", sourceKey: "k", index: 0 } });
    const model = makeModel({ pages: [page], annotations: [makeSquare({ id: "f" })] });
    const source = makeSource(bytes, { key: "k", stableIds: true });
    const inputs = { model, source, foreignIds: new Set<string>(), pageCount: 1 };
    expect(await canEmbedAnnotations(inputs)).toBe(true);
    expect(await canEmbedAnnotations({ ...inputs, model: { ...model, kind: "image" } })).toBe(
      false,
    );
    expect(await canEmbedAnnotations({ ...inputs, source: undefined })).toBe(false);
    expect(await canEmbedAnnotations({ ...inputs, source: { ...source, stableIds: false } })).toBe(
      false,
    );
    expect(await canEmbedAnnotations({ ...inputs, foreignIds: new Set(["f"]) })).toBe(false);
    expect(
      await canEmbedAnnotations({
        ...inputs,
        foreignIds: new Set(["f"]),
        model: { ...model, annotations: [makeSquare({ id: "f", flatten: true })] },
      }),
    ).toBe(true);
    expect(await canEmbedAnnotations({ ...inputs, pageCount: 2 })).toBe(false);
    expect(
      await canEmbedAnnotations({
        ...inputs,
        model: { ...model, pages: [{ ...page, rotation: 90 }] },
      }),
    ).toBe(false);
    expect(
      await canEmbedAnnotations({ ...inputs, source: { ...source, bytes: new Uint8Array([1]) } }),
    ).toBe(false);
  });
});

describe("glyphOffsets", () => {
  const font = { widths: { 65: 500, 105: 250, 32: 250 }, type: "Type1" };

  it("turns glyph widths into shares of the item width", () => {
    glyphOffsets("AiA", font)!.forEach((share, i) =>
      expect(share).toBeCloseTo([0, 0.4, 0.6, 1][i]),
    );
    expect(glyphOffsets("A?", { ...font, defaultWidth: 500 })).toEqual([0, 0.5, 1]);
    expect(glyphOffsets("Ai", { ...font, differences: {} })).toEqual([0, 2 / 3, 1]);
  });

  it("gives up where codes are not characters or widths are unknown", () => {
    expect(glyphOffsets("A", undefined)).toBeUndefined();
    expect(glyphOffsets("A", { type: "Type1" })).toBeUndefined();
    expect(glyphOffsets("A", { ...font, type: "Type0" })).toBeUndefined();
    expect(glyphOffsets("A", { ...font, isType3Font: true })).toBeUndefined();
    expect(glyphOffsets("A", { ...font, differences: { 65: "bullet" } })).toBeUndefined();
    expect(glyphOffsets("A", { ...font, differences: [undefined, "bullet"] })).toBeUndefined();
    expect(glyphOffsets("A€", font)).toBeUndefined();
    expect(glyphOffsets("A", font)).toBeUndefined();
    expect(glyphOffsets("A?", font)).toBeUndefined();
    expect(glyphOffsets("A", { widths: { 65: -1 } })).toBeUndefined();
    expect(glyphOffsets("", font)).toBeUndefined();
  });
});

describe("quadsForRange", () => {
  const text = {
    text: "abcd\nxy",
    itemStarts: [0, 5, 7],
    items: [
      { transform: [10, 0, 0, 10, 100, 200], width: 40, height: 10, length: 4 },
      // Rotated 90° (text running up), height taken from the matrix.
      { transform: [0, 10, -10, 0, 50, 50], width: 20, height: 0, length: 2 },
      { transform: [0, 0, 0, 0, 0, 0], width: 0, height: 0, length: 0 },
    ],
  };

  it("uses glyph offsets when present", () => {
    const withOffsets = {
      ...text,
      items: [{ ...text.items[0], offsets: [0, 0.4, 0.5, 0.6, 1] }, ...text.items.slice(1)],
    };
    expect(quadsForRange(withOffsets, 1, 3)).toEqual([116, 208, 124, 208, 116, 198, 124, 198]);
  });

  it("interpolates inside an item", () => {
    expect(quadsForRange(text, 1, 3)).toEqual([110, 208, 130, 208, 110, 198, 130, 198]);
  });

  it("follows the text direction", () => {
    const quad = quadsForRange(text, 5, 7).map((n) => Math.round(n));
    expect(quad).toEqual([42, 50, 42, 70, 52, 50, 52, 70]);
  });

  it("skips items outside the range and empty items", () => {
    expect(quadsForRange(text, 4, 5)).toEqual([]);
    expect(quadsForRange(text, 7, 9)).toEqual([]);
  });

  // Parity T3-02: the viewer's selection box reaches the text layer font's ascent and descent.
  it("uses the text layer's extent above and below the baseline", () => {
    const tall = { ...text, items: [{ ...text.items[0], extent: { above: 0.9, below: 0.25 } }] };
    expect(quadsForRange(tall, 1, 3)).toEqual([110, 209, 130, 209, 110, 197.5, 130, 197.5]);
  });

  it("merges the boxes of one line into one, as the viewer does", () => {
    const line = {
      text: "abcdef",
      itemStarts: [0, 4],
      items: [
        { transform: [10, 0, 0, 10, 100, 200], width: 40, height: 10, length: 4 },
        { transform: [10, 0, 0, 10, 145, 200], width: 20, height: 10, length: 2 },
      ],
    };
    expect(quadsForRange(line, 2, 6)).toEqual([120, 208, 165, 208, 120, 198, 165, 198]);
  });
});

describe("readPageText with the text layer's metrics", () => {
  it("places characters and boxes as the pdf.js text layer does (T3-02)", async () => {
    const display = await openPdfNode(new Uint8Array(readFileSync("samples/documents/text.pdf")));
    // Canvas widths count characters; the browser's kerned layout is 10 % narrower.
    const layout = {
      font: (family: string) =>
        family === "sans-serif" ? { ascent: 0.9, descent: 0.2 } : undefined,
      width: (_: string, s: string) => s.length,
      laidOutWidth: (_: string, s: string) => s.length * 0.9,
    };
    const page = await readPageText(await display.getPage(1), { layout });
    const title = page.items.find((item) => item.length === 22)!;
    expect(title.extent!.above).toBeCloseTo(0.9 / 1.1 + 0.05);
    expect(title.extent!.below).toBeCloseTo(1.1 - (0.9 / 1.1 + 0.05));
    expect(title.offsets![11]).toBeCloseTo((0.9 * 11) / 22);
    expect(title.offsets![22]).toBeCloseTo(0.9);
    const unknown = await readPageText(await display.getPage(1), {
      layout: { ...layout, font: () => undefined },
    });
    expect(unknown.items.every((item) => !item.offsets && !item.extent)).toBe(true);
    await closePdfNode(display);
  });
});

describe("decodeImageForPdf", () => {
  const draw = (mime: "image/png" | "image/jpeg" | "image/gif" | "image/webp") => {
    const canvas = createCanvas(4, 3);
    canvas.getContext("2d").fillRect(0, 0, 2, 3);
    return new Uint8Array(canvas.toBuffer(mime as "image/png"));
  };

  it("keeps PNG and upright JPEG files as they are", async () => {
    const png = draw("image/png");
    expect(await decodeImageForPdf(png, 1e8)).toEqual({
      bytes: png,
      mimeType: "image/png",
      width: 4,
      height: 3,
    });
    const jpeg = draw("image/jpeg");
    expect((await decodeImageForPdf(jpeg, 1e8))!.bytes).toBe(jpeg);
  });

  it("converts other formats to PNG", async () => {
    const webp = await decodeImageForPdf(draw("image/webp"), 1e8);
    expect(webp).toMatchObject({ mimeType: "image/png", width: 4, height: 3 });
    const tiff = await decodeImageForPdf(
      new Uint8Array(readFileSync("tests/fixtures/tiff/lzw.tif")),
      1e8,
    );
    expect(tiff?.mimeType).toBe("image/png");
    expect(
      await decodeImageForPdf(new Uint8Array(readFileSync("tests/fixtures/tiff/cmyk.tif")), 1e8),
    ).toBeNull();
  });

  it("turns rotated JPEG photos upright as JPEG", async () => {
    const plain = draw("image/jpeg");
    const exif = segment(0xffe1, exifPayload({ tags: [{ tag: ORIENTATION_TAG, value: 6 }] }));
    // SOI, then the EXIF segment, then the rest of the canvas JPEG.
    const rotated = new Uint8Array([...plain.subarray(0, 2), ...exif, ...plain.subarray(2)]);
    const result = await decodeImageForPdf(rotated, 1e8);
    expect(result).toMatchObject({ mimeType: "image/jpeg", width: 3, height: 4 });
    expect(result!.bytes).not.toBe(rotated);
  });

  it("refuses large and unknown images", async () => {
    await expect(decodeImageForPdf(draw("image/png"), 2)).rejects.toBeInstanceOf(
      ThumbnailTooLargeError,
    );
    expect(await decodeImageForPdf(new Uint8Array([1, 2, 3]), 1e8)).toBeNull();
  });
});
