// @vitest-environment node
import { PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildFormPdf, pdfPage } from "../../../tests/fixtures/export/builders";
import { annotDicts } from "../../../tests/fixtures/export/inspect";
import type { OutputPage } from "./assemble";
import { isAllowedAction, removeForbiddenActions } from "./pdfaActions";

describe("isAllowedAction", () => {
  it("accepts navigation and rejects scripts and launches", async () => {
    const { context } = await PDFDocument.create();
    expect(isAllowedAction(context, context.obj({ S: "GoTo" }))).toBe(true);
    expect(isAllowedAction(context, context.obj({ S: "URI" }))).toBe(true);
    expect(isAllowedAction(context, context.obj({ S: "JavaScript" }))).toBe(false);
    expect(isAllowedAction(context, context.obj({ S: "Launch" }))).toBe(false);
    expect(isAllowedAction(context, context.obj({}))).toBe(false);
  });

  it("allows only page navigation named actions", async () => {
    const { context } = await PDFDocument.create();
    expect(isAllowedAction(context, context.obj({ S: "Named", N: "NextPage" }))).toBe(true);
    expect(isAllowedAction(context, context.obj({ S: "Named", N: "Print" }))).toBe(false);
    expect(isAllowedAction(context, context.obj({ S: "Named" }))).toBe(false);
  });

  it("checks the /Next chain", async () => {
    const { context } = await PDFDocument.create();
    expect(isAllowedAction(context, context.obj({ S: "GoTo", Next: { S: "JavaScript" } }))).toBe(
      false,
    );
    expect(
      isAllowedAction(context, context.obj({ S: "GoTo", Next: [{ S: "URI" }, { S: "Launch" }] })),
    ).toBe(false);
    expect(isAllowedAction(context, context.obj({ S: "GoTo", Next: [{ S: "URI" }, 5] }))).toBe(
      true,
    );
  });

  it("rejects endless chains", async () => {
    const { context } = await PDFDocument.create();
    const ref = context.nextRef();
    context.assign(ref, context.obj({ S: "GoTo", Next: ref }));
    expect(isAllowedAction(context, context.lookup(ref, PDFDict))).toBe(false);
  });
});

describe("removeForbiddenActions", () => {
  it("removes scripts from catalog, pages, annotations, fields and outline", async () => {
    const doc = await PDFDocument.load((await buildFormPdf()).bytes);
    const { context } = doc;
    const js = () => context.obj({ S: "JavaScript", JS: PDFString.of("app.alert(1)") });
    doc.catalog.set(PDFName.of("AA"), context.obj({}));
    doc.catalog.set(PDFName.of("OpenAction"), js());
    doc.catalog.set(PDFName.of("Names"), context.obj({ JavaScript: {} }));
    doc.getPage(0).node.set(PDFName.of("AA"), context.obj({}));
    const [widget] = annotDicts(doc, 0);
    widget.set(PDFName.of("AA"), context.obj({}));
    widget.set(PDFName.of("A"), js());
    const field = doc.getForm().getTextField("name").acroField.dict;
    field.set(PDFName.of("AA"), context.obj({}));
    doc.catalog.set(
      PDFName.of("Outlines"),
      context.register(context.obj({ First: context.register(context.obj({ A: js() })) })),
    );
    const outputs: OutputPage[] = [{ model: pdfPage("p", "main", 0), page: doc.getPage(0) }];

    const removed = removeForbiddenActions(doc, outputs);

    expect(removed).toBe(8);
    expect(doc.catalog.has(PDFName.of("OpenAction"))).toBe(false);
    expect(widget.has(PDFName.of("A"))).toBe(false);
    expect(field.has(PDFName.of("AA"))).toBe(false);
  });

  it("keeps allowed actions and handles documents without form or outline", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    doc.catalog.set(
      PDFName.of("OpenAction"),
      doc.context.obj({ S: "GoTo", D: [page.ref, PDFName.of("Fit")] }),
    );
    page.node.set(
      PDFName.of("Annots"),
      doc.context.obj([doc.context.obj({}), doc.context.nextRef()]),
    );
    expect(removeForbiddenActions(doc, [{ model: pdfPage("p", "main", 0), page }])).toBe(0);
    expect(doc.catalog.has(PDFName.of("OpenAction"))).toBe(true);
  });

  it("stops on deep field trees and broken outline links", async () => {
    const doc = await PDFDocument.create();
    const { context } = doc;
    let kid = context.register(context.obj({ AA: {} }));
    for (let i = 0; i < 70; i++) kid = context.register(context.obj({ Kids: [kid] }));
    doc.catalog.set(PDFName.of("AcroForm"), context.obj({ Fields: [kid, context.nextRef()] }));
    doc.catalog.set(PDFName.of("Outlines"), context.obj({ First: context.nextRef() }));
    expect(removeForbiddenActions(doc, [])).toBe(0);
  });
});
