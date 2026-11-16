// @vitest-environment node
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildSourcePdf, loadedSource, pdfPage } from "../../../tests/fixtures/export/builders";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import { openWithPdfjs } from "../../../tests/fixtures/export/pdfjs";
import { makeExportOptions, makeModel, makeSource } from "../../../tests/fixtures/factories";
import { buildLayeredPdf, type FixtureLayer } from "../../../tests/fixtures/layeredPdf";
import type { DocumentModel, SourceFile } from "../model/types";
import { buildPdf } from "./buildPdf";
import { writeLayerState } from "./layers";

const RED: FixtureLayer = { name: "Grid", color: [1, 0, 0], rect: [10, 10, 50, 50] };
const BLUE: FixtureLayer = { name: "Labels", color: [0, 0, 1], rect: [100, 10, 50, 50] };

async function exportPdf(model: DocumentModel, sources: SourceFile[]): Promise<Uint8Array> {
  const pageIndices = model.pages.map((_, i) => i);
  const { bytes } = await buildPdf(
    model,
    new Map(sources.map((s) => [s.key, s])),
    makeExportOptions({ pageIndices }),
    nodeFontProvider(),
  );
  return bytes;
}

/** Layer names with their visibility as pdf.js opens the file. */
async function layersOf(bytes: Uint8Array, intent: "display" | "print" = "display") {
  const doc = await openWithPdfjs(bytes);
  const config = await doc.getOptionalContentConfig({ intent });
  const result: Record<string, boolean> = {};
  for (const [, group] of config) result[group.name as string] = group.visible;
  return { result, order: config.getOrder() as unknown[] };
}

describe("writeLayerState", () => {
  it("leaves a layered PDF unchanged when the user changed nothing", async () => {
    const source = await buildLayeredPdf({
      layers: [RED, { ...BLUE, hidden: true }],
      baseState: "OFF",
    });
    const model = makeModel({ pages: [pdfPage("p", "main", 0)] });

    const bytes = await exportPdf(model, [makeSource(source.bytes)]);

    const doc = await PDFDocument.load(bytes);
    const config = doc.catalog
      .lookup(PDFName.of("OCProperties"), PDFDict)
      .lookup(PDFName.of("D"), PDFDict);
    expect(config.get(PDFName.of("BaseState"))).toBe(PDFName.of("OFF"));
    expect((await layersOf(bytes)).result).toEqual({ Grid: true, Labels: false });
  });

  it("stores the visibility the user chose as the default state", async () => {
    const source = await buildLayeredPdf({ layers: [RED, { ...BLUE, hidden: true }] });
    const model = makeModel({
      pages: [pdfPage("p", "main", 0)],
      layerVisibility: { main: { [source.ids[0]]: false, [source.ids[1]]: true } },
    });

    const bytes = await exportPdf(model, [makeSource(source.bytes)]);

    expect((await layersOf(bytes)).result).toEqual({ Grid: false, Labels: true });
  });

  it("replaces a BaseState with explicit lists and keeps unchanged groups", async () => {
    const source = await buildLayeredPdf({ layers: [RED, BLUE], baseState: "OFF" });
    const model = makeModel({
      pages: [pdfPage("p", "main", 0)],
      layerVisibility: { main: { [source.ids[0]]: true } },
    });

    const bytes = await exportPdf(model, [makeSource(source.bytes)]);

    const config = (await PDFDocument.load(bytes)).catalog
      .lookup(PDFName.of("OCProperties"), PDFDict)
      .lookup(PDFName.of("D"), PDFDict);
    expect(config.has(PDFName.of("BaseState"))).toBe(false);
    expect((await layersOf(bytes)).result).toEqual({ Grid: true, Labels: true });
  });

  it("drops usage states of changed groups so screen and print follow the choice", async () => {
    const source = await buildLayeredPdf({
      layers: [
        { ...RED, viewState: "OFF", printState: "OFF" },
        { ...BLUE, printState: "OFF" },
      ],
    });
    const model = makeModel({
      pages: [pdfPage("p", "main", 0)],
      layerVisibility: { main: { [source.ids[0]]: true } },
    });

    const bytes = await exportPdf(model, [makeSource(source.bytes)]);

    expect((await layersOf(bytes, "display")).result).toEqual({ Grid: true, Labels: true });
    // Labels was not changed, so its author-defined print state still applies.
    expect((await layersOf(bytes, "print")).result).toEqual({ Grid: true, Labels: false });
  });

  it("ignores ids that are not groups of the source", async () => {
    const source = await buildLayeredPdf({ layers: [RED] });
    const model = makeModel({
      pages: [pdfPage("p", "main", 0)],
      layerVisibility: { main: { "999R": false, nonsense: false } },
    });

    const bytes = await exportPdf(model, [makeSource(source.bytes)]);

    expect((await layersOf(bytes)).result).toEqual({ Grid: true });
  });

  it("does not add optional content to a PDF without layers", async () => {
    const model = makeModel({
      pages: [pdfPage("p", "main", 0)],
      layerVisibility: { main: { "5R": false } },
    });

    const bytes = await exportPdf(model, [
      makeSource(await buildSourcePdf({ sizes: [[100, 100]] })),
    ]);

    const doc = await PDFDocument.load(bytes);
    expect(doc.catalog.has(PDFName.of("OCProperties"))).toBe(false);
  });

  it("merges the layers of an inserted PDF under its file name", async () => {
    const main = await buildLayeredPdf({ layers: [RED] });
    const other = await buildLayeredPdf({ layers: [{ ...BLUE, name: "Doors" }] });
    const model = makeModel({
      pages: [pdfPage("a", "main", 0), pdfPage("b", "other", 0)],
      layerVisibility: { other: { [other.ids[0]]: false } },
    });

    const bytes = await exportPdf(model, [
      makeSource(main.bytes),
      makeSource(other.bytes, { key: "other", name: "plan.pdf" }),
    ]);

    const { result, order } = await layersOf(bytes);
    expect(result).toEqual({ Grid: true, Doors: false });
    expect(order).toEqual([expect.any(String), { name: "plan.pdf", order: [expect.any(String)] }]);
  });

  it("creates optional content when only an inserted PDF has layers", async () => {
    const plain = await buildSourcePdf({ sizes: [[100, 100]] });
    const other = await buildLayeredPdf({
      layers: [RED, { ...BLUE, hidden: true }],
      noOrder: true,
      radio: true,
    });
    const model = makeModel({ pages: [pdfPage("a", "main", 0), pdfPage("b", "other", 0)] });

    const bytes = await exportPdf(model, [
      makeSource(plain),
      makeSource(other.bytes, { key: "other", name: "plan.pdf" }),
    ]);

    const doc = await openWithPdfjs(bytes);
    const config = await doc.getOptionalContentConfig();
    const groups = [...config];
    expect(groups.map(([, g]) => [g.name, g.visible])).toEqual([
      ["Grid", true],
      ["Labels", false],
    ]);
    expect(config.getOrder()).toEqual([{ name: "plan.pdf", order: groups.map(([id]) => id) }]);
    expect(groups[0][1].rbGroups).toHaveLength(1);
  });

  it("lists the primary layers in a new order before an inserted PDF's", async () => {
    const main = await buildLayeredPdf({ layers: [RED], noOrder: true });
    const other = await buildLayeredPdf({ layers: [BLUE] });
    const model = makeModel({ pages: [pdfPage("a", "main", 0), pdfPage("b", "other", 0)] });

    const bytes = await exportPdf(model, [
      makeSource(main.bytes),
      makeSource(other.bytes, { key: "other", name: "plan.pdf" }),
    ]);

    const { order } = await layersOf(bytes);
    expect(order).toEqual([expect.any(String), { name: "plan.pdf", order: [expect.any(String)] }]);
  });

  it("skips secondary sources whose pages were not copied", async () => {
    const main = await PDFDocument.load((await buildSourcePdf({ sizes: [[100, 100]] })).slice());
    const other = await PDFDocument.load((await buildLayeredPdf({ layers: [RED] })).bytes);
    const loaded = new Map([
      ["main", loadedSource(main)],
      ["other", loadedSource(other, { key: "other", isPrimary: false })],
    ]);

    writeLayerState(main, makeModel(), loaded, new Map());

    expect(main.catalog.has(PDFName.of("OCProperties"))).toBe(false);
  });

  it("adds a default configuration when the primary catalog has none", async () => {
    const source = await buildLayeredPdf({ layers: [RED] });
    const doc = await PDFDocument.load(source.bytes);
    doc.catalog.lookup(PDFName.of("OCProperties"), PDFDict).delete(PDFName.of("D"));
    const loaded = new Map([["main", loadedSource(doc)]]);

    writeLayerState(
      doc,
      makeModel({ layerVisibility: { main: { [source.ids[0]]: false } } }),
      loaded,
      new Map(),
    );

    const config = doc.catalog
      .lookup(PDFName.of("OCProperties"), PDFDict)
      .lookup(PDFName.of("D"), PDFDict);
    expect(config.lookup(PDFName.of("OFF"))?.toString()).toBe(
      `[ ${source.ids[0].replace("R", " 0 R")} ]`,
    );
  });
});
