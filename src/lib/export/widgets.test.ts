// @vitest-environment node
import { PDFDocument, PDFName, PDFObjectCopier, PDFPage, PDFRef } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildFormPdf, loadedSource, pdfPage } from "../../../tests/fixtures/export/builders";
import { annotDicts } from "../../../tests/fixtures/export/inspect";
import { makeModel, makePage, makeWidget } from "../../../tests/fixtures/factories";
import type { OutputPage } from "./assemble";
import { parsePdfjsId } from "./pdfObjects";
import { keptWidgetRefs, placeImportedWidgets, widgetSource, widgetsOnPages } from "./widgets";

async function setup() {
  const form = await buildFormPdf();
  const doc = await PDFDocument.load(form.bytes);
  doc.addPage();
  const source = loadedSource(doc, {
    file: { ...loadedSource(doc).file, importedIds: form.widgetIds.name },
  });
  const model = makeModel({ pages: [pdfPage("p1", "main", 0), pdfPage("p2", "main", 1)] });
  const outputPages: OutputPage[] = doc
    .getPages()
    .map((page, i) => ({ model: model.pages[i], page }));
  const pageById = new Map(outputPages.map((p) => [p.model.id, p]));
  return { form, doc, source, model, outputPages, pageById, loaded: new Map([["main", source]]) };
}

describe("widgetSource", () => {
  it("uses the source of the widget's page, else the source that imported it", async () => {
    const { model, loaded, form } = await setup();
    expect(widgetSource(model, makeWidget({ pageId: "p1", sourceId: "1R" }), loaded)?.key).toBe(
      "main",
    );
    const imagePage = makeModel({
      pages: [makePage({ id: "img", source: { kind: "image", sourceKey: "x" } })],
    });
    expect(
      widgetSource(
        imagePage,
        makeWidget({ pageId: "img", sourceId: form.widgetIds.name[0] }),
        loaded,
      )?.key,
    ).toBe("main");
    expect(widgetSource(imagePage, makeWidget({ pageId: "img" }), loaded)).toBeUndefined();
  });
});

describe("keptWidgetRefs", () => {
  it("collects parsed widget references per source", async () => {
    const { model, loaded, form } = await setup();
    model.fields = [
      makeWidget({ pageId: "p1", sourceId: form.widgetIds.name[0] }),
      makeWidget({ pageId: "p1", sourceId: form.widgetIds.terms[0] }),
      makeWidget({ pageId: "p1", sourceId: "inline" }),
      makeWidget({ pageId: "p1" }),
    ];
    const kept = keptWidgetRefs(model, loaded);
    expect(kept.get("main")?.size).toBe(2);
  });
});

describe("placeImportedWidgets", () => {
  it("moves widgets to their model page and applies new rectangles", async () => {
    const { model, loaded, form, outputPages, pageById, doc } = await setup();
    model.fields = [
      makeWidget({ pageId: "p2", sourceId: form.widgetIds.name[0], rect: [10, 10, 110, 30] }),
    ];

    const changed = placeImportedWidgets({
      model,
      outputPages,
      pageById,
      loaded,
      copiers: new Map(),
    });

    expect(changed.size).toBe(1);
    expect(annotDicts(doc, 1)).toHaveLength(1);
    expect(annotDicts(doc, 0)).toHaveLength(5);
    expect(annotDicts(doc, 1)[0].lookup(PDFName.of("Rect"))?.toString()).toBe("[ 10 10 110 30 ]");
  });

  it("leaves unchanged rectangles alone", async () => {
    const { model, loaded, form, outputPages, pageById, doc } = await setup();
    const rect = doc.getForm().getTextField("name").acroField.getWidgets()[0].getRectangle();
    model.fields = [
      makeWidget({
        pageId: "p1",
        sourceId: form.widgetIds.name[0],
        rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
      }),
    ];
    expect(
      placeImportedWidgets({ model, outputPages, pageById, loaded, copiers: new Map() }).size,
    ).toBe(0);
  });

  it("takes widgets of unexported pages off the output", async () => {
    const { model, loaded, form, outputPages, doc } = await setup();
    model.fields = [makeWidget({ pageId: "gone", sourceId: form.widgetIds.name[0] })];
    model.pages.push(pdfPage("gone", "main", 0));
    placeImportedWidgets({ model, outputPages, pageById: new Map(), loaded, copiers: new Map() });
    expect(annotDicts(doc, 0)).toHaveLength(5);
  });

  it("copies widgets of secondary sources through their copier", async () => {
    const { form, model } = await setup();
    const source = loadedSource(await PDFDocument.load(form.bytes), {
      key: "form",
      isPrimary: false,
    });
    const out = await PDFDocument.create();
    const copier = PDFObjectCopier.for(source.doc.context, out.context);
    const leaf = copier.copy(source.doc.getPage(0).node);
    const page = PDFPage.of(leaf, out.context.register(leaf), out);
    out.addPage(page);
    const output = { model: pdfPage("f1", "form", 0), page };
    model.pages = [output.model];
    model.fields = [
      makeWidget({ pageId: "f1", sourceId: form.widgetIds.name[0], rect: [1, 1, 2, 2] }),
    ];

    const changed = placeImportedWidgets({
      model,
      outputPages: [output],
      pageById: new Map([["f1", output]]),
      loaded: new Map([["form", source]]),
      copiers: new Map([["form", copier]]),
    });

    expect(changed.size).toBe(1);
    expect(annotDicts(out, 0)).toHaveLength(6);
  });

  it("skips secondary widgets without copier and references that are not widgets", async () => {
    const { form, model, outputPages, pageById, loaded, doc } = await setup();
    const secondary = new Map([["main", { ...loaded.get("main")!, isPrimary: false }]]);
    model.fields = [
      makeWidget({ pageId: "p1", sourceId: form.widgetIds.name[0], rect: [1, 1, 2, 2] }),
    ];
    expect(
      placeImportedWidgets({ model, outputPages, pageById, loaded: secondary, copiers: new Map() })
        .size,
    ).toBe(0);

    const pageRef = doc.getPage(1).ref;
    model.fields = [makeWidget({ pageId: "p1", sourceId: `${pageRef.objectNumber}R` })];
    expect(
      placeImportedWidgets({ model, outputPages, pageById, loaded, copiers: new Map() }).size,
    ).toBe(0);
    expect(parsePdfjsId(`${pageRef.objectNumber}R`)).toBeInstanceOf(PDFRef);
  });
});

describe("widgetsOnPages", () => {
  it("lists widget annotations only", async () => {
    const { outputPages } = await setup();
    expect(widgetsOnPages(outputPages)).toHaveLength(6);
  });
});
