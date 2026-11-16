// @vitest-environment node
import { PDFDict, PDFDocument, PDFName, PDFObjectCopier, PDFString } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildFormPdf } from "../../../tests/fixtures/export/builders";
import {
  acroFormOf,
  fieldsOf,
  isWidget,
  mergeDefaultResources,
  pruneFields,
  registerWidgetFields,
  rootFieldOf,
} from "./formTree";

async function formDoc() {
  return PDFDocument.load((await buildFormPdf()).bytes);
}

function widgetRefs(doc: PDFDocument) {
  return doc
    .getForm()
    .getFields()
    .flatMap((field) =>
      field.acroField
        .getWidgets()
        .map(
          (w) =>
            doc.context.getObjectRef(w.dict) as NonNullable<
              ReturnType<typeof doc.context.getObjectRef>
            >,
        ),
    );
}

describe("acroFormOf", () => {
  it("returns the existing form or creates one on request", async () => {
    const doc = await PDFDocument.create();
    expect(acroFormOf(doc, false)).toBeUndefined();
    const created = acroFormOf(doc, true);
    expect(acroFormOf(doc, false)).toBe(created);
    expect(created?.has(PDFName.of("Fields"))).toBe(true);
  });
});

describe("fieldsOf", () => {
  it("creates /Fields when missing", async () => {
    const doc = await PDFDocument.create();
    const form = doc.context.obj({});
    expect(fieldsOf(doc.context, form)).toBe(fieldsOf(doc.context, form));
  });
});

describe("isWidget", () => {
  it("checks the subtype", async () => {
    const doc = await PDFDocument.create();
    expect(isWidget(doc.context, doc.context.obj({ Subtype: "Widget" }))).toBe(true);
    expect(isWidget(doc.context, doc.context.obj({ Subtype: "Link" }))).toBe(false);
  });
});

describe("rootFieldOf", () => {
  it("walks up to the top-level field", async () => {
    const doc = await formDoc();
    const [widget] = widgetRefs(doc);
    expect(rootFieldOf(doc.context, widget)).toBe(doc.getForm().getTextField("name").ref);
  });

  it("returns undefined for widgets without field or broken chains", async () => {
    const doc = await PDFDocument.create();
    const lone = doc.context.register(doc.context.obj({ Subtype: "Widget" }));
    const dangling = doc.context.register(doc.context.obj({ Parent: doc.context.nextRef() }));
    expect(rootFieldOf(doc.context, lone)).toBeUndefined();
    expect(rootFieldOf(doc.context, dangling)).toBeUndefined();
  });

  it("stops on cyclic parent chains", async () => {
    const doc = await PDFDocument.create();
    const ref = doc.context.nextRef();
    doc.context.assign(ref, doc.context.obj({ Parent: ref }));
    expect(rootFieldOf(doc.context, ref)).toBeUndefined();
  });
});

describe("registerWidgetFields", () => {
  it("adds missing root fields to /Fields", async () => {
    const doc = await formDoc();
    const fields = fieldsOf(doc.context, acroFormOf(doc, false) as PDFDict);
    const count = fields.size();
    const widgets = widgetRefs(doc);
    fields.remove(0);
    registerWidgetFields(doc, widgets);
    expect(fields.size()).toBe(count);
  });

  it("does nothing without fields", async () => {
    const doc = await PDFDocument.create();
    registerWidgetFields(doc, []);
    expect(acroFormOf(doc, false)).toBeUndefined();
  });
});

describe("pruneFields", () => {
  it("removes widgets that are gone and fields without widgets", async () => {
    const doc = await formDoc();
    const plan = doc.getForm().getRadioGroup("plan");
    const [keep] = plan.acroField.getWidgets().map((w) => doc.context.getObjectRef(w.dict));
    pruneFields(doc, new Set([keep as NonNullable<typeof keep>]));
    const names = doc
      .getForm()
      .getFields()
      .map((f) => f.getName());
    expect(names).toEqual(["plan"]);
    expect(doc.getForm().getRadioGroup("plan").acroField.getWidgets()).toHaveLength(1);
  });

  it("removes terminal fields without kids that are not widgets", async () => {
    const doc = await PDFDocument.create();
    const form = acroFormOf(doc, true) as PDFDict;
    fieldsOf(doc.context, form).push(
      doc.context.register(doc.context.obj({ T: PDFString.of("empty") })),
    );
    fieldsOf(doc.context, form).push(doc.context.obj({ T: PDFString.of("direct") }));
    pruneFields(doc, new Set());
    expect(fieldsOf(doc.context, form).size()).toBe(1);
  });

  it("does nothing without a form", async () => {
    const doc = await PDFDocument.create();
    pruneFields(doc, new Set());
    expect(acroFormOf(doc, false)).toBeUndefined();
  });
});

describe("mergeDefaultResources", () => {
  it("copies fonts from the source /DR that the output lacks", async () => {
    const source = await formDoc();
    const font = source.context.register(
      source.context.obj({ Type: "Font", BaseFont: "Helvetica" }),
    );
    const sourceForm = acroFormOf(source, false) as PDFDict;
    sourceForm.set(PDFName.of("DR"), source.context.obj({ Font: { Helv: font, Same: font } }));
    const doc = await PDFDocument.create();
    const form = acroFormOf(doc, true) as PDFDict;
    form.set(PDFName.of("DR"), doc.context.obj({ Font: { Same: doc.context.obj({}) } }));

    mergeDefaultResources(doc, source, PDFObjectCopier.for(source.context, doc.context));

    const fonts = form.lookup(PDFName.of("DR"), PDFDict).lookup(PDFName.of("Font"), PDFDict);
    expect(fonts.keys().map(String).sort()).toEqual(["/Helv", "/Same"]);
  });

  it("creates /DR and /Font in the output when needed", async () => {
    const source = await formDoc();
    (acroFormOf(source, false) as PDFDict).set(
      PDFName.of("DR"),
      source.context.obj({ Font: { F: source.context.obj({}) } }),
    );
    const doc = await PDFDocument.create();
    mergeDefaultResources(doc, source, PDFObjectCopier.for(source.context, doc.context));
    const dr = (acroFormOf(doc, false) as PDFDict).lookup(PDFName.of("DR"), PDFDict);
    expect(dr.lookup(PDFName.of("Font"), PDFDict).has(PDFName.of("F"))).toBe(true);
    const withDr = await PDFDocument.create();
    (acroFormOf(withDr, true) as PDFDict).set(PDFName.of("DR"), withDr.context.obj({}));
    mergeDefaultResources(withDr, source, PDFObjectCopier.for(source.context, withDr.context));
    expect(
      (acroFormOf(withDr, false) as PDFDict)
        .lookup(PDFName.of("DR"), PDFDict)
        .has(PDFName.of("Font")),
    ).toBe(true);
  });

  it("does nothing when the source has no default fonts", async () => {
    const source = await PDFDocument.create();
    const doc = await PDFDocument.create();
    mergeDefaultResources(doc, source, PDFObjectCopier.for(source.context, doc.context));
    expect(acroFormOf(doc, false)).toBeUndefined();
  });
});
