// @vitest-environment node
// The writer's fonts need Node; the XFDF fixtures are parsed with jsdom's DOMParser.
/**
 * spec AP2.4 and AP3.4: the PDF writer for callouts and carets. The model
 * annotations come from standard XFDF (the spec leaves the inner field names of `callout` open).
 * - Callout: `/FreeText` with `/IT /FreeTextCallout`, `/CL` (6 or 4 numbers), `/LE`, `/RD`, and an
 *   appearance that draws the leader line, not just the box.
 * - Caret: `/Caret` with `/Sy`, `/RD` and an appearance; a replace mark also writes ONE
 *   `/StrikeOut` with `/NM` `${id}-s`, `/IRT` → the caret and `/RT /Group`; the caret has the comment.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
} from "@cantoo/pdf-lib";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import {
  CALLOUT,
  CALLOUT_XFDF,
  CARET,
  INSERT_CARET_XFDF,
  replaceXfdf,
} from "../../../tests/fixtures/calloutCaretPdfs";
import { makeTestContext } from "../../../tests/fixtures/export/context";
import { annotDicts, streamText, subtypeOf } from "../../../tests/fixtures/export/inspect";
import { parseXfdf } from "../xfdf/parseXfdf";
import { writeAnnotations } from "./annotationWriter";

globalThis.DOMParser ??= new JSDOM().window.DOMParser;

async function written(xfdf: string) {
  const { ctx, warnings } = await makeTestContext();
  const { annotations } = parseXfdf(xfdf, ctx.model.pages);
  ctx.model.annotations = annotations;
  await writeAnnotations(ctx, true);
  const doc = await PDFDocument.load(await ctx.doc.save({ updateFieldAppearances: false }));
  return { doc, dicts: annotDicts(doc, 0), annotations, warnings };
}

const name = (dict: PDFDict, key: string) =>
  dict.lookupMaybe(PDFName.of(key), PDFName)?.decodeText();
const nums = (dict: PDFDict, key: string) =>
  dict
    .lookupMaybe(PDFName.of(key), PDFArray)
    ?.asArray()
    .map((n) => (n instanceof PDFNumber ? n.asNumber() : Number.NaN));
const text = (dict: PDFDict, key: string) => {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : undefined;
};
const appearance = (doc: PDFDocument, dict: PDFDict) => {
  const ap = dict.lookupMaybe(PDFName.of("AP"), PDFDict);
  const normal = ap?.get(PDFName.of("N"));
  return normal instanceof PDFRef ? streamText(doc, normal) : "";
};
/** Number of `l` (line-to) operators in a content stream. */
const lineTos = (content: string) => content.split(/\s+/).filter((token) => token === "l").length;

describe("callout writer (AP2.4)", () => {
  it("writes /IT /FreeTextCallout, /CL, /LE and /RD", async () => {
    const { dicts } = await written(CALLOUT_XFDF);

    expect(dicts.map(subtypeOf)).toEqual(["FreeText"]);
    const [dict] = dicts;
    expect(name(dict, "IT")).toBe("FreeTextCallout");
    expect(nums(dict, "CL")).toEqual([...CALLOUT.cl]);
    expect(name(dict, "LE")).toBe("OpenArrow");
    expect(nums(dict, "RD")).toEqual([...CALLOUT.rd]);
    expect(text(dict, "Contents")).toBe(CALLOUT.text);
  });

  it("writes the 4-number /CL for a callout without knee", async () => {
    const { dicts } = await written(CALLOUT_XFDF.replace(CALLOUT.cl.join(","), "110,510,180,600"));

    expect(nums(dicts[0], "CL")).toEqual([110, 510, 180, 600]);
  });

  it("keeps the arrow tip inside /Rect", async () => {
    const { dicts } = await written(CALLOUT_XFDF);

    const [x1, y1, x2, y2] = nums(dicts[0], "Rect")!;
    expect(x1).toBeLessThanOrEqual(CALLOUT.cl[0]);
    expect(y1).toBeLessThanOrEqual(CALLOUT.cl[1]);
    expect(x2).toBeGreaterThanOrEqual(CALLOUT.cl[0]);
    expect(y2).toBeGreaterThanOrEqual(CALLOUT.cl[1]);
  });

  it("draws the leader line in the appearance, which a plain text box does not", async () => {
    const plainXfdf = CALLOUT_XFDF.replace(
      / intent="[^"]*" callout="[^"]*" head="[^"]*" fringe="[^"]*"/,
      "",
    );
    const callout = await written(CALLOUT_XFDF);
    const plain = await written(plainXfdf);

    const calloutLines = lineTos(appearance(callout.doc, callout.dicts[0]));
    const plainLines = lineTos(appearance(plain.doc, plain.dicts[0]));
    expect(calloutLines).toBeGreaterThanOrEqual(2);
    expect(calloutLines).toBeGreaterThan(plainLines);
  });

  it("writes no /C for a bordered callout, which Acrobat would read as the box background (review r1)", async () => {
    const { dicts } = await written(CALLOUT_XFDF);

    expect(dicts[0].has(PDFName.of("C"))).toBe(false);
  });

  it("writes no callout entries for a plain text box (guard)", async () => {
    const plainXfdf = CALLOUT_XFDF.replace(
      / intent="[^"]*" callout="[^"]*" head="[^"]*" fringe="[^"]*"/,
      "",
    );
    const { dicts } = await written(plainXfdf);

    expect(dicts[0].has(PDFName.of("CL"))).toBe(false);
    expect(name(dicts[0], "IT")).toBeUndefined();
  });
});

describe("caret writer (AP3.4)", () => {
  it("writes an insert caret as /Caret with /Sy, /RD, an appearance and its replies", async () => {
    const { dicts, doc } = await written(INSERT_CARET_XFDF);

    const carets = dicts.filter((d) => subtypeOf(d) === "Caret");
    expect(carets).toHaveLength(1);
    const [caret] = carets;
    expect(name(caret, "Sy")).toBe("P");
    expect(nums(caret, "RD")).toHaveLength(4);
    expect(text(caret, "Contents")).toBe(CARET.insertion);
    expect(appearance(doc, caret).trim().length).toBeGreaterThan(0);
    const replies = dicts.filter((d) => subtypeOf(d) === "Text" && d.has(PDFName.of("IRT")));
    expect(replies.map((d) => text(d, "Contents"))).toEqual(["Agreed"]);
    expect(dicts.some((d) => subtypeOf(d) === "StrikeOut")).toBe(false);
  });

  it("writes a replace mark as a caret plus one grouped strike-out with id `${id}-s`", async () => {
    const { dicts, doc, annotations } = await written(replaceXfdf("caret"));

    const carets = dicts.filter((d) => subtypeOf(d) === "Caret");
    const strikes = dicts.filter((d) => subtypeOf(d) === "StrikeOut");
    expect(carets).toHaveLength(1);
    expect(strikes).toHaveLength(1);
    const [caret] = carets;
    const [strike] = strikes;
    const id = annotations[0].id;
    expect(name(caret, "Sy")).toBe("None");
    expect(text(caret, "Contents")).toBe(CARET.replacement);
    expect(text(strike, "NM")).toBe(`${id}-s`);
    expect(name(strike, "RT")).toBe("Group");
    const irt = strike.get(PDFName.of("IRT"));
    expect(irt).toBeInstanceOf(PDFRef);
    expect(doc.context.lookup(irt as PDFRef)).toBe(caret);
    expect(nums(strike, "QuadPoints")).toHaveLength(8);
    expect(appearance(doc, strike).trim().length).toBeGreaterThan(0);
  });
});
