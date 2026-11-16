// @vitest-environment node
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import {
  buildSourcePdf,
  pdfPage,
  TINY_PNG,
  tinyJpeg,
} from "../../../tests/fixtures/export/builders";
import type { OutputPage } from "./assemble";
import { scanSourceContent } from "./pdfaScan";

async function scan(prepare: (doc: PDFDocument) => Promise<void> | void, part: 1 | 2 | 3 = 2) {
  const doc = await PDFDocument.create();
  doc.addPage([100, 100]);
  await prepare(doc);
  const outputs: OutputPage[] = [{ model: pdfPage("p", "main", 0), page: doc.getPage(0) }];
  return scanSourceContent(outputs, part).map((w) => w.code);
}

describe("scanSourceContent", () => {
  it("finds nothing in clean content", async () => {
    expect(await scan(() => undefined)).toEqual([]);
    const doc = await PDFDocument.load(await buildSourcePdf({ embeddedText: true }));
    expect(
      scanSourceContent([{ model: pdfPage("p", "main", 0), page: doc.getPage(0) }], 1),
    ).toEqual([]);
  });

  it("reports fonts without embedded program, also in annotation appearances", async () => {
    const doc = await PDFDocument.load(await buildSourcePdf({ standardFontText: true }));
    const warnings = scanSourceContent(
      [{ model: pdfPage("p", "main", 0), page: doc.getPage(0) }],
      2,
    );
    expect(warnings).toMatchObject([
      {
        code: "PDFA_SOURCE_FONT_NOT_EMBEDDED",
        message: expect.stringContaining("Helvetica"),
        pageIndex: 0,
      },
    ]);
    expect(
      await scan((d) => {
        const { context } = d;
        const font = context.obj({
          Type: "Font",
          Subtype: "Type0",
          BaseFont: "X",
          DescendantFonts: [context.obj({ FontDescriptor: {} })],
        });
        const ap = context.register(
          context.stream("", {
            Subtype: "Form",
            BBox: [0, 0, 1, 1],
            Resources: { Font: { F: font } },
          }),
        );
        const square = context.register(context.obj({ Subtype: "Square", AP: { N: ap } }));
        d.getPage(0).node.set(
          PDFName.of("Annots"),
          context.obj([square, context.register(context.obj({}))]),
        );
      }),
    ).toEqual(["PDFA_SOURCE_FONT_NOT_EMBEDDED"]);
  });

  it("ignores Type 3 fonts and names unnamed fonts", async () => {
    expect(
      await scan((d) =>
        d
          .getPage(0)
          .node.setFontDictionary(
            PDFName.of("F"),
            d.context.register(d.context.obj({ Subtype: "Type3" })),
          ),
      ),
    ).toEqual([]);
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    page.node.setFontDictionary(
      PDFName.of("F"),
      doc.context.register(doc.context.obj({ Subtype: "TrueType" })),
    );
    expect(scanSourceContent([{ model: pdfPage("p", "main", 0), page }], 2)[0].message).toContain(
      "unnamed font",
    );
  });

  it("reports PDF/A-1 font subsets without glyph list", async () => {
    const codes = await scan((d) => {
      const { context } = d;
      const descriptor = context.obj({ FontFile2: context.register(context.stream("")) });
      const cid = context.obj({
        BaseFont: "ABCDEF+Sub",
        Subtype: "Type0",
        DescendantFonts: [context.obj({ FontDescriptor: descriptor })],
      });
      const type1 = context.obj({
        BaseFont: "ABCDEF+One",
        Subtype: "Type1",
        FontDescriptor: { FontFile: context.register(context.stream("")) },
      });
      const tt = context.obj({
        BaseFont: "ABCDEF+TT",
        Subtype: "TrueType",
        FontDescriptor: { FontFile2: context.register(context.stream("")) },
      });
      d.getPage(0).node.setFontDictionary(PDFName.of("F1"), context.register(cid));
      d.getPage(0).node.setFontDictionary(PDFName.of("F2"), context.register(type1));
      d.getPage(0).node.setFontDictionary(PDFName.of("F3"), context.register(tt));
    }, 1);
    expect(codes).toEqual(["PDFA_SOURCE_FONT_SUBSET"]);
  });

  it("reports DeviceCMYK in content, colour spaces and images", async () => {
    expect(await scan((d) => d.getPage(0).pushOperators())).toEqual([]);
    expect(
      await scan((d) => {
        d.getPage(0).node.addContentStream(
          d.context.register(d.context.flateStream("0 0 0 1 k 0 0 10 10 re f")),
        );
      }),
    ).toEqual(["PDFA_SOURCE_CMYK"]);
    expect(
      await scan((d) => {
        const resources = d.getPage(0).node.Resources();
        resources?.set(
          PDFName.of("ColorSpace"),
          d.context.obj({ CS0: ["Indexed", d.context.register(PDFName.of("DeviceCMYK")), 1, ""] }),
        );
      }),
    ).toEqual(["PDFA_SOURCE_CMYK"]);
    expect(
      await scan(async (d) => {
        const image = await d.embedJpg(tinyJpeg(4));
        d.getPage(0).drawImage(image, { x: 0, y: 0, width: 10, height: 10 });
        await d.flush();
      }),
    ).toEqual(["PDFA_SOURCE_CMYK"]);
  });

  it("reports transparency for PDF/A-1 only", async () => {
    const transparent = async (d: PDFDocument) => {
      const image = await d.embedPng(TINY_PNG);
      d.getPage(0).drawImage(image, {
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        opacity: 0.5,
        blendMode: "Multiply" as never,
      });
      d.getPage(0).node.set(PDFName.of("Group"), d.context.obj({ S: "Transparency" }));
      await d.flush();
    };
    expect(await scan(transparent, 1)).toEqual(["PDFA_SOURCE_TRANSPARENCY"]);
    expect(await scan(transparent, 2)).toEqual([]);
  });

  it("checks graphics states and transparency groups of forms", async () => {
    const states = [
      { CA: 0.5 },
      { ca: 0.5 },
      { BM: "Screen" },
      { SMask: { S: "Alpha" } },
      { BM: "Normal", SMask: "None" },
    ];
    const results = await Promise.all(
      states.map((state) =>
        scan((d) => {
          d.getPage(0)
            .node.Resources()
            ?.set(PDFName.of("ExtGState"), d.context.obj({ GS: state as never }));
        }, 1),
      ),
    );
    expect(results).toEqual([
      ["PDFA_SOURCE_TRANSPARENCY"],
      ["PDFA_SOURCE_TRANSPARENCY"],
      ["PDFA_SOURCE_TRANSPARENCY"],
      ["PDFA_SOURCE_TRANSPARENCY"],
      [],
    ]);
    expect(
      await scan((d) => {
        const form = d.context.register(
          d.context.stream("", {
            Subtype: "Form",
            BBox: [0, 0, 1, 1],
            Group: { S: "Transparency" },
          }),
        );
        d.getPage(0)
          .node.Resources()
          ?.set(PDFName.of("XObject"), d.context.obj({ X: form, Y: d.context.obj({}) }));
      }, 1),
    ).toEqual(["PDFA_SOURCE_TRANSPARENCY"]);
  });

  it("skips streams it cannot decode and single content streams", async () => {
    expect(
      await scan((d) => {
        d.getPage(0).node.set(
          PDFName.of("Contents"),
          d.context.register(d.context.stream("garbage", { Filter: "JBIG2Decode" })),
        );
      }),
    ).toEqual([]);
  });
});
