// @vitest-environment node
import { PDFDocument, PDFName, PDFStream } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildAnnotatedPdf, buildFormPdf, pdfPage } from "../../../tests/fixtures/export/builders";
import { annotDicts, subtypeOf, xobjectNames } from "../../../tests/fixtures/export/inspect";
import type { OutputPage } from "./assemble";
import {
  flattenPage,
  isMarkup,
  normalAppearance,
  placementMatrix,
  removeAnnotations,
} from "./flatten";
import type { ExportWarning } from "./types";

async function pageOf(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  const output: OutputPage = { model: pdfPage("p", "main", 0), page: doc.getPage(0) };
  return { doc, output };
}

describe("placementMatrix", () => {
  it("is the identity when the box equals the rectangle", () => {
    expect(placementMatrix([0, 0, 10, 10], [0, 0, 10, 10], [1, 0, 0, 1, 0, 0])).toEqual([
      1, 0, 0, 1, 0, 0,
    ]);
  });

  it("scales and moves the transformed box onto the rectangle", () => {
    expect(placementMatrix([100, 100, 120, 110], [0, 0, 10, 10], [1, 0, 0, 1, 0, 0])).toEqual([
      2, 0, 0, 1, 100, 100,
    ]);
    // A 90° form matrix turns the 20 × 10 box into 10 × 20.
    expect(placementMatrix([0, 0, 10, 20], [0, 0, 20, 10], [0, 1, -1, 0, 0, 0])).toEqual([
      1, 0, 0, 1, 10, 0,
    ]);
  });

  it("returns undefined for empty boxes", () => {
    expect(placementMatrix([0, 0, 1, 1], [0, 0, 0, 5], [1, 0, 0, 1, 0, 0])).toBeUndefined();
  });
});

describe("normalAppearance", () => {
  it("returns /N or the state named by /AS and registers direct streams", async () => {
    const doc = await PDFDocument.create();
    const { context } = doc;
    const stream = context.register(context.stream("", { BBox: [0, 0, 1, 1] }));
    expect(normalAppearance(context, context.obj({ AP: { N: stream } }))).toBe(stream);
    expect(normalAppearance(context, context.obj({ AP: { N: { On: stream } }, AS: "On" }))).toBe(
      stream,
    );
    expect(normalAppearance(context, context.obj({ AP: { N: { On: stream } } }))).toBeUndefined();
    expect(
      normalAppearance(context, context.obj({ AP: { N: context.register(context.obj({})) } })),
    ).toBeUndefined();
    const direct = normalAppearance(context, context.obj({ AP: { N: context.stream("", {}) } }));
    expect(context.lookup(direct as never)).toBeInstanceOf(PDFStream);
    expect(normalAppearance(context, context.obj({}))).toBeUndefined();
  });
});

describe("flattenPage", () => {
  it("draws appearances into the page and removes the annotations with their popups", async () => {
    const { doc, output } = await pageOf((await buildAnnotatedPdf()).bytes);
    const warnings: ExportWarning[] = [];

    flattenPage(output, 0, isMarkup, (w) => warnings.push(w));

    expect(annotDicts(doc, 0).map(subtypeOf)).toEqual(["Link"]);
    expect(xobjectNames(doc, 0)).toHaveLength(1);
    // The hidden note is removed without drawing and without a warning.
    expect(warnings).toEqual([]);
  });

  it("warns about visible annotations without appearance", async () => {
    const { doc, output } = await pageOf((await buildAnnotatedPdf()).bytes);
    annotDicts(doc, 0)[2].set(PDFName.of("F"), doc.context.obj(4));
    const warnings: ExportWarning[] = [];
    flattenPage(output, 3, isMarkup, (w) => warnings.push(w));
    expect(warnings).toMatchObject([{ code: "FLATTEN_NO_APPEARANCE", pageIndex: 3 }]);
  });

  it("treats appearances without a valid box or rectangle as missing", async () => {
    const { doc, output } = await pageOf((await buildAnnotatedPdf()).bytes);
    const [square] = annotDicts(doc, 0);
    const ap = square.lookup(PDFName.of("AP")) as never as { lookup(n: PDFName): PDFStream };
    ap.lookup(PDFName.of("N")).dict.delete(PDFName.of("BBox"));
    const warnings: ExportWarning[] = [];
    flattenPage(
      output,
      0,
      (s) => s === "Square",
      (w) => warnings.push(w),
    );
    expect(warnings).toHaveLength(1);

    const second = await pageOf((await buildAnnotatedPdf()).bytes);
    annotDicts(second.doc, 0)[0].delete(PDFName.of("Rect"));
    const more: ExportWarning[] = [];
    flattenPage(
      second.output,
      0,
      (s) => s === "Square",
      (w) => more.push(w),
    );
    expect(more).toHaveLength(1);
  });

  it("skips appearances with an empty box without warning", async () => {
    const { doc, output } = await pageOf((await buildAnnotatedPdf()).bytes);
    const [square] = annotDicts(doc, 0);
    const ap = square.lookup(PDFName.of("AP")) as never as { lookup(n: PDFName): PDFStream };
    ap.lookup(PDFName.of("N")).dict.set(PDFName.of("BBox"), doc.context.obj([0, 0, 0, 0]));
    const warnings: ExportWarning[] = [];
    flattenPage(
      output,
      0,
      (s) => s === "Square",
      (w) => warnings.push(w),
    );
    expect(warnings).toEqual([]);
    expect(xobjectNames(doc, 0)).toHaveLength(0);
  });

  it("flattens form widgets by their appearance state", async () => {
    const { doc, output } = await pageOf((await buildFormPdf()).bytes);
    flattenPage(
      output,
      0,
      (s) => s === "Widget",
      () => undefined,
    );
    expect(annotDicts(doc, 0)).toEqual([]);
    expect(xobjectNames(doc, 0).length).toBeGreaterThanOrEqual(5);
  });

  it("does nothing for pages without annotations", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    flattenPage({ model: pdfPage("p", "main", 0), page }, 0, isMarkup, () => undefined);
    expect(page.node.Annots()).toBeUndefined();
  });
});

describe("removeAnnotations", () => {
  it("removes matching annotations and skips pages without any", async () => {
    const { doc, output } = await pageOf((await buildAnnotatedPdf()).bytes);
    removeAnnotations([output, { model: output.model, page: doc.getPage(1) }], isMarkup);
    expect(annotDicts(doc, 0).map(subtypeOf)).toEqual(["Link"]);
  });
});

describe("isMarkup", () => {
  it("is true for everything except links and widgets", () => {
    expect(isMarkup("Square")).toBe(true);
    expect(isMarkup("Popup")).toBe(true);
    expect(isMarkup(undefined)).toBe(true);
    expect(isMarkup("Link")).toBe(false);
    expect(isMarkup("Widget")).toBe(false);
  });
});
