// @vitest-environment node
/**
 * Clarification C6: PDF export and stamp burn-in show Polish, Catalan and Russian text with the
 * Latin-extended and Cyrillic Noto subsets, loaded only for text that needs them.
 */
import { describe, expect, it, vi } from "vitest";
import { buildSourcePdf, pdfPage } from "../../../tests/fixtures/export/builders";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import { openWithPdfjs } from "../../../tests/fixtures/export/pdfjs";
import {
  makeAnnotation,
  makeExportOptions,
  makeModel,
  makeSource,
} from "../../../tests/fixtures/factories";
import { enUS } from "../i18n/messages/en-US";
import { zhCN } from "../i18n/messages/zh-CN";
import { zhTW } from "../i18n/messages/zh-TW";
import type { AnnotationOutput, FreeTextAnnotation, StampAnnotation } from "../model/types";
import { buildPdf } from "./buildPdf";

const SIZE = { width: 600, height: 800 };
const page = pdfPage("page-1", "main", 0, SIZE);

function stamp(id: string, label: string, subLabel: string, y: number): StampAnnotation {
  return makeAnnotation<StampAnnotation>({
    type: "stamp",
    id,
    pageId: page.id,
    rect: [60, y, 360, y + 60],
    rotation: 0,
    isSignature: false,
    appearance: { kind: "text", label, subLabel, color: "#B91C1C" },
  });
}

function freeText(text: string): FreeTextAnnotation {
  return makeAnnotation<FreeTextAnnotation>({
    type: "freetext",
    id: "text-1",
    pageId: page.id,
    rect: [60, 100, 560, 160],
    text,
    font: { family: "Helvetica", size: 12, bold: false, italic: false },
    textColor: "#000000",
    align: "left",
    fillColor: null,
    borderWidth: 0,
  });
}

async function exportText(
  annotations: (StampAnnotation | FreeTextAnnotation)[],
  output: AnnotationOutput,
  provider = nodeFontProvider(),
) {
  const source = makeSource(await buildSourcePdf({ sizes: [[SIZE.width, SIZE.height]] }));
  const { bytes, warnings } = await buildPdf(
    makeModel({ pages: [page], annotations }),
    new Map([["main", source]]),
    makeExportOptions({ annotations: output }),
    provider,
  );
  const doc = await openWithPdfjs(bytes);
  const content = await (await doc.getPage(1)).getTextContent();
  // pdf.js reports one item per font run, so a word mixing subsets spans several items.
  const text = content.items.map((item) => ("str" in item ? item.str : "")).join("");
  return { text, warnings };
}

describe("C6 export fonts", { timeout: 60000 }, () => {
  it("flattened text stamps and free text keep Polish, Russian and Catalan characters", async () => {
    const { text, warnings } = await exportText(
      [
        stamp("stamp-pl", "ZAPŁACONO", "Aprovació", 600),
        stamp("stamp-ru", "ОПЛАЧЕНО", "Łódź", 400),
        freeText("Aprovació ОПЛАЧЕНО ZAPŁACONO"),
      ],
      "flatten",
    );

    for (const word of ["ZAPŁACONO", "ОПЛАЧЕНО", "Aprovació", "Łódź"]) expect(text).toContain(word);
    expect(text).not.toContain("?");
    expect(warnings.filter((w) => w.code === "FONT_MISSING_GLYPHS")).toEqual([]);
  });

  it("decomposed accents (NFD) are drawn like composed ones (review r2)", async () => {
    // "Zażółć" with combining dot above, acute and ogonek instead of the precomposed letters.
    const { text, warnings } = await exportText(
      [freeText("Zaz\u0307o\u0301\u0142c\u0301 a\u0328")],
      "flatten",
    );

    expect(text).toContain("Zażółć");
    expect(text).toContain("ą");
    expect(warnings.filter((w) => w.code === "FONT_MISSING_GLYPHS")).toEqual([]);
  });

  it("burned-in stamps keep Polish and Russian labels", async () => {
    const { text } = await exportText(
      [stamp("stamp-pl", "ZAPŁACONO", "", 600), stamp("stamp-ru", "ОПЛАЧЕНО", "", 400)],
      "burnStamps",
    );

    expect(text).toContain("ZAPŁACONO");
    expect(text).toContain("ОПЛАЧЕНО");
    expect(text).not.toContain("?");
  });

  it("Latin-only text loads only the Latin files", async () => {
    const provider = nodeFontProvider();
    const load = vi.spyOn(provider, "load");

    await exportText(
      [stamp("stamp-de", "GENEHMIGT", "Grüße €", 600), freeText("Größe: 5 €")],
      "flatten",
      provider,
    );

    expect(load).toHaveBeenCalled();
    expect(load.mock.calls.every(([, , , subset]) => subset === "latin")).toBe(true);
  });

  it("characters outside every subset still become ? (typed CJK)", async () => {
    const { text, warnings } = await exportText([freeText("付款 OK")], "flatten");

    expect(text).toContain("?? OK");
    expect(warnings.some((w) => w.code === "FONT_MISSING_GLYPHS")).toBe(true);
  });
});

describe("C6 preset stamp labels", () => {
  it.each([
    ["zh-CN", zhCN],
    ["zh-TW", zhTW],
  ])("%s keeps the English labels", (_tag, messages) => {
    const keys = Object.keys(enUS).filter((key) =>
      key.startsWith("stamp_"),
    ) as (keyof typeof enUS)[];

    expect(keys).toHaveLength(10);
    for (const key of keys) expect(messages[key]).toBe(enUS[key]);
  });
});
