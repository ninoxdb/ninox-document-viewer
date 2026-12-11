// @vitest-environment node
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
} from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import {
  buildAnnotatedPdf,
  buildSourcePdf,
  fileSource,
  pdfPage,
  TINY_PNG,
  tinyJpeg,
} from "../../../tests/fixtures/export/builders";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import { validationCases } from "../../../tests/fixtures/export/validationSuite";
import {
  annotDicts,
  arrayOf,
  subtypeOf,
  xobjectNames,
} from "../../../tests/fixtures/export/inspect";
import { annotationsOf, attachmentsOf, openWithPdfjs } from "../../../tests/fixtures/export/pdfjs";
import {
  makeExportOptions,
  makeModel,
  makePage,
  makeSource,
  makeSquare,
} from "../../../tests/fixtures/factories";
import type { DocumentModel, PdfExportOptions, SourceFile } from "../model/types";
import { buildPdf } from "./buildPdf";

const fonts = nodeFontProvider();

function registry(...sources: SourceFile[]) {
  return new Map(sources.map((s) => [s.key, s]));
}

async function exportPdf(
  model: DocumentModel,
  sources: SourceFile[],
  options: Partial<PdfExportOptions> = {},
) {
  return buildPdf(model, registry(...sources), makeExportOptions(options), fonts);
}

function header(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes.subarray(0, 8));
}

describe("buildPdf", () => {
  it("writes the selected pages in the selected order", async () => {
    const bytes = await buildSourcePdf({
      sizes: [
        [100, 200],
        [300, 400],
      ],
    });
    const model = makeModel({
      pages: [
        pdfPage("a", "main", 0, { width: 100, height: 200 }),
        pdfPage("b", "main", 1, { width: 300, height: 400 }),
      ],
    });

    const result = await exportPdf(model, [makeSource(bytes)], { pageIndices: [1, 0] });

    const doc = await openWithPdfjs(result.bytes);
    expect(doc.numPages).toBe(2);
    expect((await doc.getPage(1)).view).toEqual([0, 0, 300, 400]);
    expect((await doc.getPage(2)).view).toEqual([0, 0, 100, 200]);
    expect(result.warnings).toEqual([]);
  });

  it("drops unselected pages", async () => {
    const model = makeModel({ pages: [pdfPage("a", "main", 0), pdfPage("b", "main", 1)] });
    const result = await exportPdf(model, [makeSource(await buildSourcePdf())], {
      pageIndices: [1],
    });
    expect((await openWithPdfjs(result.bytes)).numPages).toBe(1);
  });

  it("adds the user rotation to the page's own rotation", async () => {
    const bytes = await buildSourcePdf({ rotations: [90, 0] });
    const model = makeModel({
      pages: [
        pdfPage("a", "main", 0, { baseRotation: 90, rotation: 270 }),
        pdfPage("b", "main", 1, { rotation: 180 }),
      ],
    });

    const result = await exportPdf(model, [makeSource(bytes)], { pageIndices: [0, 1] });

    const doc = await openWithPdfjs(result.bytes);
    expect((await doc.getPage(1)).rotate).toBe(0);
    expect((await doc.getPage(2)).rotate).toBe(180);
  });

  it("keeps attributes inherited from the page tree", async () => {
    const doc = await PDFDocument.load(await buildSourcePdf({ sizes: [[200, 300]] }));
    const page = doc.getPage(0);
    const mediaBox = page.node.get(PDFName.of("MediaBox"));
    page.node.delete(PDFName.of("MediaBox"));
    doc.catalog.Pages().set(PDFName.of("MediaBox"), mediaBox as PDFArray);
    const model = makeModel({ pages: [pdfPage("a", "main", 0)] });

    const result = await exportPdf(model, [makeSource(await doc.save())]);

    expect((await (await openWithPdfjs(result.bytes)).getPage(1)).view).toEqual([0, 0, 200, 300]);
  });

  it("copies pages of other PDFs and duplicates reused pages", async () => {
    const main = makeSource(await buildSourcePdf({ sizes: [[100, 100]] }));
    const other = makeSource(
      await buildSourcePdf({
        sizes: [
          [200, 200],
          [300, 300],
        ],
      }),
      { key: "other" },
    );
    const model = makeModel({
      pages: [
        pdfPage("a", "main", 0),
        pdfPage("b", "other", 1),
        pdfPage("c", "other", 1),
        pdfPage("d", "main", 0),
      ],
    });

    const result = await exportPdf(model, [main, other], { pageIndices: [0, 1, 2, 3] });

    const doc = await openWithPdfjs(result.bytes);
    const views = await Promise.all([1, 2, 3, 4].map(async (n) => (await doc.getPage(n)).view));
    expect(views).toEqual([
      [0, 0, 100, 100],
      [0, 0, 300, 300],
      [0, 0, 300, 300],
      [0, 0, 100, 100],
    ]);
  });

  it("creates image and blank pages for image documents", async () => {
    const model = makeModel({
      kind: "image",
      pages: [
        makePage({ id: "img", source: { kind: "image", sourceKey: "png" }, width: 2, height: 2 }),
        makePage({
          id: "jpg",
          source: { kind: "image", sourceKey: "jpg" },
          width: 1,
          height: 1,
          originX: 5,
          originY: 5,
        }),
        makePage({ id: "blank", source: { kind: "blank" }, width: 50, height: 60 }),
      ],
    });
    const png = { ...fileSource("png", TINY_PNG, "image/png"), kind: "image" as const };
    const jpg = { ...fileSource("jpg", tinyJpeg(3), "image/jpeg"), kind: "image" as const };

    const result = await exportPdf(model, [png, jpg], { pageIndices: [0, 1, 2] });

    const doc = await PDFDocument.load(result.bytes);
    expect(doc.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([
      [2, 2],
      [1, 1],
      [50, 60],
    ]);
    expect(doc.getPage(1).getMediaBox()).toMatchObject({ x: 5, y: 5 });
  });

  it("rejects image pages that are neither PNG nor JPEG", async () => {
    const model = makeModel({ pages: [makePage({ source: { kind: "image", sourceKey: "gif" } })] });
    const gif = fileSource("gif", new TextEncoder().encode("GIF89a"), "image/gif");
    await expect(exportPdf(model, [gif])).rejects.toMatchObject({ code: "IMAGE_UNSUPPORTED" });
  });

  it("rejects pages past the end of their source", async () => {
    const model = makeModel({ pages: [pdfPage("a", "main", 5)] });
    await expect(exportPdf(model, [makeSource(await buildSourcePdf())])).rejects.toMatchObject({
      code: "SOURCE_PAGE_MISSING",
    });
    const copied = makeModel({ pages: [pdfPage("a", "main", 0), pdfPage("b", "other", 9)] });
    const other = makeSource(await buildSourcePdf(), { key: "other" });
    await expect(
      exportPdf(copied, [makeSource(await buildSourcePdf()), other], { pageIndices: [1] }),
    ).rejects.toMatchObject({ code: "SOURCE_PAGE_MISSING" });
  });

  it("validates the page selection", async () => {
    const model = makeModel();
    const source = makeSource(await buildSourcePdf());
    await expect(exportPdf(model, [source], { pageIndices: [] })).rejects.toMatchObject({
      code: "NO_PAGES",
    });
    await expect(exportPdf(model, [source], { pageIndices: [3] })).rejects.toMatchObject({
      code: "INVALID_PAGE_INDEX",
    });
    await expect(exportPdf(model, [source], { pageIndices: [0.5] })).rejects.toMatchObject({
      code: "INVALID_PAGE_INDEX",
    });
  });

  it("refuses to protect PDF/A output", async () => {
    const protection = {
      userPassword: "",
      ownerPassword: "owner",
      permissions: {
        printing: "none" as const,
        copying: false,
        modifying: false,
        annotating: false,
        fillingForms: false,
        contentAccessibility: true,
        documentAssembly: false,
      },
    };
    await expect(
      exportPdf(makeModel(), [makeSource(await buildSourcePdf())], {
        version: "PDF/A-2b",
        protection,
      }),
    ).rejects.toMatchObject({ code: "PDFA_ENCRYPTION" });
  });

  it("refuses to protect PDF 1.4 output, whose strings the library would leave unencrypted", async () => {
    const protection = {
      userPassword: "open-me",
      ownerPassword: "owner",
      permissions: {
        printing: "none" as const,
        copying: false,
        modifying: false,
        annotating: false,
        fillingForms: false,
        contentAccessibility: true,
        documentAssembly: false,
      },
    };
    await expect(
      exportPdf(makeModel(), [makeSource(await buildSourcePdf())], { version: "1.4", protection }),
    ).rejects.toMatchObject({ code: "PROTECTION_VERSION" });
  });

  it.each(["1.5", "1.7", "2.0"] as const)(
    "encrypts annotation texts of protected PDF %s output",
    async (version) => {
      const model = makeModel({
        pages: [pdfPage("page-1", "main", 0)],
        annotations: [makeSquare({ pageId: "page-1", contents: "SECRET-COMMENT-TEXT" })],
      });
      const result = await exportPdf(model, [makeSource(await buildSourcePdf())], {
        version,
        protection: {
          userPassword: "open-me",
          ownerPassword: "owner",
          permissions: {
            printing: "none",
            copying: false,
            modifying: false,
            annotating: false,
            fillingForms: false,
            contentAccessibility: true,
            documentAssembly: false,
          },
        },
      });
      expect(new TextDecoder("latin1").decode(result.bytes)).not.toContain("SECRET-COMMENT-TEXT");
      const doc = await openWithPdfjs(result.bytes, "open-me");
      const annots = await (await doc.getPage(1)).getAnnotations();
      expect(annots.map((a: { contentsObj?: { str: string } }) => a.contentsObj?.str)).toContain(
        "SECRET-COMMENT-TEXT",
      );
    },
  );

  it("replaces imported annotations with their model versions", async () => {
    const annotated = await buildAnnotatedPdf();
    const model = makeModel({
      pages: [pdfPage("page-1", "main", 0)],
      annotations: [
        makeSquare({
          id: "model-square",
          pageId: "page-1",
          contents: "From the model",
          sourceId: annotated.squareId,
        }),
      ],
    });
    const source = makeSource(annotated.bytes, { importedIds: [annotated.squareId] });

    const result = await exportPdf(model, [source]);

    const annots = await annotationsOf(result.bytes);
    const squares = annots.filter((a) => a.subtype === "Square");
    expect(squares).toHaveLength(1);
    expect(squares[0].contentsObj?.str).toBe("From the model");
    expect(annots.some((a) => a.subtype === "Popup" && a.id === annotated.popupId)).toBe(false);
    expect(annots.some((a) => a.subtype === "Link")).toBe(false);
  });

  it("keeps links to exported pages and remaps links of copied pages", async () => {
    const annotated = await buildAnnotatedPdf();
    const model = makeModel({
      pages: [
        pdfPage("blank", "main", 0),
        pdfPage("p1", "annotated", 0),
        pdfPage("p2", "annotated", 1),
      ],
    });
    const sources = [
      makeSource(await buildSourcePdf()),
      makeSource(annotated.bytes, { key: "annotated" }),
    ];

    const result = await exportPdf(model, sources, { pageIndices: [0, 1, 2] });

    const doc = await PDFDocument.load(result.bytes);
    const links = annotDicts(doc, 1).filter((a) => subtypeOf(a) === "Link");
    expect(links).toHaveLength(1);
    expect(arrayOf(links[0], "Dest")?.get(0)).toBe(doc.getPage(2).ref);
    const pageObjects = doc.context
      .enumerateIndirectObjects()
      .filter(
        ([, object]) =>
          object instanceof PDFDict && object.get(PDFName.of("Type")) === PDFName.of("Page"),
      );
    expect(pageObjects).toHaveLength(3);
  });

  it("removes links of copied pages whose target is not exported", async () => {
    const annotated = await buildAnnotatedPdf();
    const model = makeModel({
      pages: [pdfPage("blank", "main", 0), pdfPage("p1", "annotated", 0)],
    });
    const sources = [
      makeSource(await buildSourcePdf()),
      makeSource(annotated.bytes, { key: "annotated" }),
    ];

    const result = await exportPdf(model, sources, { pageIndices: [0, 1] });

    expect((await annotationsOf(result.bytes, 2)).some((a) => a.subtype === "Link")).toBe(false);
  });

  it("removes links of the primary document to dropped pages", async () => {
    const annotated = await buildAnnotatedPdf();
    const model = makeModel({ pages: [pdfPage("p1", "main", 0), pdfPage("p2", "main", 1)] });

    const result = await exportPdf(model, [makeSource(annotated.bytes)], { pageIndices: [0] });

    expect((await annotationsOf(result.bytes)).some((a) => a.subtype === "Link")).toBe(false);
  });

  it("removes markup annotations when annotations are excluded", async () => {
    const annotated = await buildAnnotatedPdf();
    const model = makeModel({
      pages: [pdfPage("p1", "main", 0), pdfPage("p2", "main", 1)],
      annotations: [makeSquare({ pageId: "p1" })],
    });

    const result = await exportPdf(model, [makeSource(annotated.bytes)], {
      annotations: "exclude",
      pageIndices: [0, 1],
    });

    expect((await annotationsOf(result.bytes)).map((a) => a.subtype)).toEqual(["Link"]);
  });

  it("flattens annotations into the page content", async () => {
    const annotated = await buildAnnotatedPdf();
    const model = makeModel({
      pages: [pdfPage("p1", "main", 0), pdfPage("p2", "main", 1)],
      annotations: [
        makeSquare({
          pageId: "p1",
          replies: [{ id: "r", author: "a", contents: "c", createdAt: "x" }],
        }),
      ],
    });

    const result = await exportPdf(model, [makeSource(annotated.bytes)], {
      annotations: "flatten",
      pageIndices: [0, 1],
    });

    expect((await annotationsOf(result.bytes)).map((a) => a.subtype)).toEqual(["Link"]);
    expect(result.warnings.map((w) => w.code)).toEqual([]);
    const doc = await PDFDocument.load(result.bytes);
    expect(xobjectNames(doc, 0).filter((name) => name.startsWith("FlatAnnot"))).toHaveLength(2);
  });

  it("writes bookmarks and attachments", async () => {
    const model = makeModel({
      pages: [pdfPage("p1", "main", 0), pdfPage("p2", "main", 1)],
      bookmarks: [
        { id: "b1", pageId: "p2", title: "Zweite Seite", createdAt: "2026-01-01T00:00:00Z" },
        { id: "b2", pageId: "p1", title: "Dropped", createdAt: "2026-01-01T00:00:00Z" },
      ],
      attachments: [
        {
          id: "a1",
          name: "data.csv",
          mimeType: "text/csv",
          description: "Numbers",
          relationship: "Data",
          sourceKey: "csv",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
    });
    const csv = fileSource("csv", new TextEncoder().encode("a,b"), "text/csv");

    const result = await exportPdf(model, [makeSource(await buildSourcePdf()), csv], {
      pageIndices: [1],
    });

    const doc = await openWithPdfjs(result.bytes);
    const outline = await doc.getOutline();
    expect(outline.map((item) => item.title)).toEqual(["Zweite Seite"]);
    expect(await doc.getPageIndex(outline[0].dest?.[0] as never)).toBe(0);
    const [attachment] = await attachmentsOf(result.bytes);
    expect(attachment.filename).toBe("data.csv");
    expect(attachment.description).toBe("Numbers");
    expect(new TextDecoder().decode(attachment.content ?? undefined)).toBe("a,b");
  });

  it("writes title, author and producer", async () => {
    const result = await exportPdf(makeModel(), [makeSource(await buildSourcePdf())], {
      title: "Quarterly report",
      author: "Jane Example",
    });
    const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
    expect(doc.getTitle()).toBe("Quarterly report");
    expect(doc.getAuthor()).toBe("Jane Example");
    expect(doc.getProducer()).toBe("NinoxDocumentViewer");
  });

  it.each([
    ["1.4", "%PDF-1.4", false],
    ["1.5", "%PDF-1.5", true],
    ["1.6", "%PDF-1.6", true],
    ["1.7", "%PDF-1.7", true],
    ["2.0", "%PDF-2.0", true],
  ] as const)(
    "writes version %s with the right header and object streams",
    async (version, expected, objectStreams) => {
      const result = await exportPdf(makeModel(), [makeSource(await buildSourcePdf())], {
        version,
      });
      expect(header(result.bytes)).toBe(expected);
      expect(new TextDecoder("latin1").decode(result.bytes).includes("/ObjStm")).toBe(
        objectStreams,
      );
    },
  );

  it("starts from an empty document when the model has no PDF pages", async () => {
    const model = makeModel({
      kind: "image",
      pages: [makePage({ source: { kind: "blank" }, width: 10, height: 10 })],
    });
    const result = await exportPdf(model, []);
    expect((await openWithPdfjs(result.bytes)).numPages).toBe(1);
  });

  it("encrypts with the cipher of the chosen version", async () => {
    const protection = {
      userPassword: "open-me",
      ownerPassword: "",
      permissions: {
        printing: "lowResolution" as const,
        copying: false,
        modifying: false,
        annotating: true,
        fillingForms: true,
        contentAccessibility: true,
        documentAssembly: false,
      },
    };
    for (const [version, v] of [
      ["1.5", 2],
      ["1.6", 4],
      ["1.7", 5],
    ] as const) {
      const result = await exportPdf(makeModel(), [makeSource(await buildSourcePdf())], {
        version,
        protection,
      });
      await expect(openWithPdfjs(result.bytes)).rejects.toThrow();
      const doc = await openWithPdfjs(result.bytes, "open-me");
      expect(doc.numPages).toBe(1);
      const encrypt = new TextDecoder("latin1").decode(result.bytes).match(/\/V (\d)/);
      expect(Number(encrypt?.[1])).toBe(v);
    }
  });

  it("removes a PDF/A claim of the source from plain PDF output", async () => {
    const source = await buildSourcePdf({ pdfa: "2B" });
    const result = await exportPdf(makeModel(), [makeSource(source)], { version: "1.7" });
    const doc = await PDFDocument.load(result.bytes);
    const metadata = doc.context.lookup(doc.catalog.get(PDFName.of("Metadata"))) as PDFRawStream;
    expect(new TextDecoder().decode(decodePDFRawStream(metadata).decode())).not.toContain(
      "pdfaid:part",
    );
  });

  it("writes PDF/A-3b with output intent, XMP and associated files", async () => {
    const cases = await validationCases();
    const pdfa3 = cases.find((c) => c.name === "pdfa-3b-include");
    if (!pdfa3) throw new Error("validation case missing");

    const result = await buildPdf(pdfa3.model, pdfa3.sources, pdfa3.options, fonts);

    expect(result.warnings).toEqual([]);
    expect(header(result.bytes)).toBe("%PDF-1.7");
    const doc = await PDFDocument.load(result.bytes);
    const metadata = doc.context.lookup(doc.catalog.get(PDFName.of("Metadata"))) as PDFRawStream;
    expect(new TextDecoder().decode(decodePDFRawStream(metadata).decode())).toMatch(
      /pdfaid:part(>|=")3/,
    );
    expect(doc.catalog.lookup(PDFName.of("OutputIntents"), PDFArray).size()).toBe(1);
    expect(doc.catalog.lookup(PDFName.of("AF"), PDFArray).size()).toBe(2);
    expect(doc.getAttachments().map((a) => a.afRelationship)).toEqual(["Data", "Supplement"]);
    expect(new TextDecoder("latin1").decode(result.bytes)).not.toMatch(/\/BaseFont \/Helvetica\b/);
  });
});
