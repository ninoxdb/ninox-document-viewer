// @vitest-environment node
import { PDFDict, PDFDocument, PDFName, PDFRef } from "@cantoo/pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { describe, expect, it } from "vitest";
import {
  buildFormPdf,
  buildSourcePdf,
  everyWidget,
  pdfjsId,
  pdfPage,
} from "../../../tests/fixtures/export/builders";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import { formValuesOf, streamText } from "../../../tests/fixtures/export/inspect";
import { annotationsOf } from "../../../tests/fixtures/export/pdfjs";
import {
  makeExportOptions,
  makeModel,
  makeSource,
  makeWidget,
} from "../../../tests/fixtures/factories";
import type { DocumentModel, FormWidget, PdfExportOptions } from "../model/types";
import { buildPdf } from "./buildPdf";
import { FontRegistry } from "./fontRegistry";

async function exportForm(
  model: Partial<DocumentModel>,
  options: Partial<PdfExportOptions> = {},
  importAll = true,
) {
  const form = await buildFormPdf();
  const importedIds = importAll ? Object.values(form.widgetIds).flat() : [];
  const source = makeSource(form.bytes, { importedIds });
  const result = await buildPdf(
    makeModel({ pages: [pdfPage("page-1", "main", 0)], ...model }),
    new Map([["main", source]]),
    makeExportOptions(options),
    nodeFontProvider(),
  );
  return { ...result, form };
}

function imported(
  widgetIds: Record<string, string[]>,
  name: string,
  overrides: Partial<FormWidget> = {},
): FormWidget[] {
  return widgetIds[name].map((sourceId) =>
    makeWidget({ pageId: "page-1", name, sourceId, ...overrides }),
  );
}

const fieldValues = formValuesOf;

describe("updateForm", () => {
  it("writes model values into kept imported fields", async () => {
    const form = await buildFormPdf();
    const fields = ["name", "terms", "plan", "colors", "country"].flatMap((name) =>
      imported(form.widgetIds, name),
    );
    const { bytes, warnings } = await exportForm({
      fields,
      formValues: { name: "Ada", terms: true, plan: "pro", colors: ["red", "blue"], country: "CH" },
    });

    expect(warnings).toEqual([]);
    expect(await fieldValues(bytes)).toEqual({
      name: "Ada",
      terms: true,
      plan: "pro",
      colors: ["red", "blue"],
      country: ["CH"],
    });
  });

  it("removes imported widgets and fields the model deleted", async () => {
    const form = await buildFormPdf();
    const { bytes } = await exportForm({ fields: imported(form.widgetIds, "name") });
    expect(Object.keys(await fieldValues(bytes))).toEqual(["name"]);
    expect((await annotationsOf(bytes)).map((a) => a.fieldName)).toEqual(["name"]);
  });

  it("keeps a field while one of its widgets remains", async () => {
    const form = await buildFormPdf();
    const [first] = imported(form.widgetIds, "plan");
    const { bytes } = await exportForm({ fields: [first] });
    const annots = await annotationsOf(bytes);
    expect(annots.map((a) => a.fieldName)).toEqual(["plan"]);
  });

  it("moves resized widgets and regenerates their appearance", async () => {
    const form = await buildFormPdf();
    const { bytes } = await exportForm({
      fields: imported(form.widgetIds, "name", { rect: [60, 650, 400, 680] }),
      formValues: { name: "Resized" },
    });
    const [widget] = await annotationsOf(bytes);
    expect(widget.rect).toEqual([60, 650, 400, 680]);
    const doc = await PDFDocument.load(bytes);
    const field = doc.getForm().getTextField("name");
    const ap = field.acroField.getWidgets()[0].getNormalAppearance();
    expect(ap).toBeDefined();
  });

  it("fits auto-size text into the field and keeps fixed sizes", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]);
    const form = doc.getForm();
    const boxes = {
      single: { rect: [50, 700, 250, 726], multiline: false, da: "/Helv 0 Tf 0 g" },
      multi: { rect: [50, 600, 520, 662], multiline: true, da: "/Helv 0 Tf 0 g" },
      fixed: { rect: [50, 500, 250, 526], multiline: false, da: "/Helv 9 Tf 0 g" },
    } as const;
    const fields = Object.entries(boxes).map(([name, { rect, multiline, da }]) => {
      const field = form.createTextField(name);
      if (multiline) field.enableMultiline();
      field.addToPage(page, {
        x: rect[0],
        y: rect[1],
        width: rect[2] - rect[0],
        height: rect[3] - rect[1],
      });
      field.acroField.setDefaultAppearance(da);
      const ref = doc.context.getObjectRef(field.acroField.getWidgets()[0].dict) as PDFRef;
      return makeWidget({ name, rect: [...rect], multiline, sourceId: pdfjsId(ref) });
    });
    const source = makeSource(await doc.save({ updateFieldAppearances: false }), {
      importedIds: fields.map((w) => w.sourceId!),
    });
    const long = "Johanna Katharina Müller-Lüdenscheidt";
    const { bytes } = await buildPdf(
      makeModel({
        pages: [pdfPage("page-1", "main", 0)],
        fields,
        formValues: { single: long, multi: `${long}\n${long}\n${long}`, fixed: long },
      }),
      new Map([["main", source]]),
      makeExportOptions(),
      nodeFontProvider(),
    );

    const out = await PDFDocument.load(bytes);
    out.registerFontkit(fontkit);
    const { font } = await new FontRegistry(out, nodeFontProvider(), () => {}).get(
      "Helvetica",
      false,
      false,
    );
    const drawnSize = (name: string) => {
      const widget = out.getForm().getTextField(name).acroField.getWidgets()[0];
      const ap = widget.dict.lookup(PDFName.of("AP"), PDFDict).get(PDFName.of("N"));
      const text = streamText(out, ap as PDFRef);
      return Number(/([\d.]+)\s+Tf/.exec(text)?.[1]);
    };
    const single = drawnSize("single");
    // The appearance clips to the box less border and padding: 196 x 22 pt.
    expect(font.widthOfTextAtSize(long, single)).toBeLessThanOrEqual(196);
    expect(font.heightAtSize(single)).toBeLessThanOrEqual(22);
    expect(drawnSize("multi")).toBe(12);
    expect(drawnSize("fixed")).toBe(9);
    // /DA stays auto-sized for viewers that rebuild the appearance.
    expect(out.getForm().getTextField("single").acroField.getDefaultAppearance()).toBe(
      "/Helv 0 Tf 0 g",
    );
  });

  it("keeps fields that were not imported", async () => {
    const { bytes } = await exportForm({ formValues: { name: "Untouched import" } }, {}, false);
    expect(await fieldValues(bytes)).toMatchObject({ name: "Untouched import", plan: null });
  });

  it("creates new fields of every type with their values", async () => {
    const { fields, values } = everyWidget("page-1");
    const { bytes, warnings } = await exportForm({ fields, formValues: values }, {}, true);

    expect(warnings).toEqual([]);
    const annots = (await annotationsOf(bytes)).filter((a) => a.fieldName?.startsWith("new."));
    const byName = (name: string) => annots.filter((a) => a.fieldName === name);
    expect(byName("new.text")[0]).toMatchObject({
      fieldType: "Tx",
      fieldValue: "Jane Example",
      required: true,
      maxLen: 40,
      alternativeText: "Your name",
    });
    expect(byName("new.notes")[0]).toMatchObject({
      multiLine: true,
      fieldValue: "Line one\nLine two",
    });
    expect(byName("new.check")[0]).toMatchObject({
      checkBox: true,
      exportValue: "On",
      fieldValue: "On",
    });
    expect(byName("new.radio").map((a) => a.buttonValue)).toEqual(["a", "b"]);
    expect(byName("new.radio")[0].fieldValue).toBe("b");
    expect(byName("new.list")[0]).toMatchObject({
      multiSelect: true,
      fieldValue: ["One", "Three"],
    });
    expect(byName("new.combo")[0]).toMatchObject({
      combo: true,
      readOnly: true,
      fieldValue: ["Gamma"],
    });
    expect(byName("new.sign")[0]).toMatchObject({ fieldType: "Sig", hasAppearance: true });
    const doc = await PDFDocument.load(bytes);
    const acroForm = doc.catalog.lookup(PDFName.of("AcroForm"));
    expect(acroForm?.toString()).toContain("/NdvSans");
  });

  it("adds new widgets to an existing field of the same name and type", async () => {
    const form = await buildFormPdf();
    const extra = makeWidget({
      pageId: "page-1",
      name: "name",
      type: "text",
      rect: [300, 300, 400, 320],
    });
    const { bytes } = await exportForm({
      fields: [...imported(form.widgetIds, "name"), extra],
      formValues: { name: "Both" },
    });
    const widgets = (await annotationsOf(bytes)).filter((a) => a.fieldName === "name");
    expect(widgets).toHaveLength(2);
    expect(widgets.every((w) => w.fieldValue === "Both")).toBe(true);
  });

  it("warns about type conflicts and skips the conflicting widgets", async () => {
    const form = await buildFormPdf();
    const clash = makeWidget({ pageId: "page-1", name: "name", type: "checkbox" });
    const mixed = [
      makeWidget({ pageId: "page-1", name: "mixed", type: "text" }),
      makeWidget({ pageId: "page-1", name: "mixed", type: "checkbox" }),
    ];
    const { bytes, warnings } = await exportForm({
      fields: [...imported(form.widgetIds, "name"), clash, ...mixed],
    });
    expect(warnings.map((w) => w.code)).toEqual(["FIELD_TYPE_CONFLICT", "FIELD_TYPE_CONFLICT"]);
    expect((await annotationsOf(bytes)).filter((a) => a.fieldName === "mixed")).toHaveLength(1);
  });

  it("regenerates all appearances and drops NeedAppearances for PDF/A", async () => {
    const form = await buildFormPdf();
    const doc = await PDFDocument.load(form.bytes);
    doc.getForm().acroForm.dict.set(PDFName.of("NeedAppearances"), doc.context.obj(true));
    const source = makeSource(await doc.save());
    const result = await buildPdf(
      makeModel({ pages: [pdfPage("page-1", "main", 0)] }),
      new Map([["main", source]]),
      makeExportOptions({ version: "PDF/A-2b" }),
      nodeFontProvider(),
    );
    const out = await PDFDocument.load(result.bytes);
    expect(out.getForm().acroForm.dict.has(PDFName.of("NeedAppearances"))).toBe(false);
    const fonts = new TextDecoder("latin1").decode(result.bytes);
    expect(fonts).not.toMatch(/\/BaseFont \/Helvetica\b/);
  });

  it("removes XFA data and warns", async () => {
    const form = await buildFormPdf();
    const doc = await PDFDocument.load(form.bytes);
    doc.catalog.lookup(PDFName.of("AcroForm"), PDFDict).set(PDFName.of("XFA"), doc.context.obj([]));
    const source = makeSource(await doc.save({ updateFieldAppearances: false }));
    const result = await buildPdf(
      makeModel({ pages: [pdfPage("page-1", "main", 0)] }),
      new Map([["main", source]]),
      makeExportOptions(),
      nodeFontProvider(),
    );
    expect(result.warnings.map((w) => w.code)).toEqual(["XFA_REMOVED"]);
  });

  it("flattens form fields into the page and removes the form", async () => {
    const form = await buildFormPdf();
    const { bytes } = await exportForm(
      { fields: imported(form.widgetIds, "name"), formValues: { name: "Flat" } },
      { flattenForms: true },
    );
    expect(await annotationsOf(bytes)).toEqual([]);
    const doc = await PDFDocument.load(bytes);
    expect(doc.catalog.has(PDFName.of("AcroForm"))).toBe(false);
  });

  it("does nothing for documents without form and without new fields", async () => {
    const result = await buildPdf(
      makeModel({ pages: [pdfPage("page-1", "main", 0)], formValues: { ghost: "x" } }),
      new Map([["main", makeSource(await buildSourcePdf())]]),
      makeExportOptions(),
      nodeFontProvider(),
    );
    const doc = await PDFDocument.load(result.bytes);
    expect(doc.catalog.has(PDFName.of("AcroForm"))).toBe(false);
  });

  it("copies fields from other PDFs into the form", async () => {
    const form = await buildFormPdf();
    const model = makeModel({
      pages: [pdfPage("page-1", "main", 0), pdfPage("page-2", "form", 0)],
      formValues: { country: "AT" },
    });
    const result = await buildPdf(
      model,
      new Map([
        ["main", makeSource(await buildSourcePdf())],
        ["form", makeSource(form.bytes, { key: "form" })],
      ]),
      makeExportOptions({ pageIndices: [0, 1] }),
      nodeFontProvider(),
    );
    expect(await fieldValues(result.bytes)).toMatchObject({ country: ["AT"], name: "" });
  });
});
