// @vitest-environment node
/**
 * Spec sign-record SL4 (PDF side): a signature stamp with `signingLine` draws the line at the
 * bottom of its box in the regular stamp font at 5 pt, shrinks it to 4 pt to fit, then wraps it
 * to at most 2 lines; the signature itself is scaled into the rest of the box (aspect kept); the
 * colour is the ink colour (#000000 for images); rotation turns the whole box. The same operators
 * must reach the page when `burnStamps` draws the stamp in (SL5, LC9).
 *
 * The line text is glyph-encoded by the embedded font, so the tests count `Tj`/`BT` blocks and
 * read `Tf` sizes, transforms and colours from the decoded operators.
 */
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  type PDFObject,
} from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildSourcePdf, pdfPage, TINY_PNG } from "../../../../tests/fixtures/export/builders";
import { makeTestContext } from "../../../../tests/fixtures/export/context";
import { nodeFontProvider } from "../../../../tests/fixtures/export/fonts";
import { streamText } from "../../../../tests/fixtures/export/inspect";
import {
  makeAnnotation,
  makeExportOptions,
  makeModel,
  makeSource,
} from "../../../../tests/fixtures/factories";
import type { AnnotationOutput, StampAnnotation, StampAppearance } from "../../model/types";
import { buildPdf } from "../buildPdf";
import { hexToRgb } from "../color";
import { buildStampAppearance } from "./stamp";
import { textWidth } from "./text";

type SignedStamp = StampAnnotation & { signingLine?: string };

const LINE = "Signed with NinoxDocumentViewer | Anna Berg [u-anna] | 2026-03-04 05:06 UTC";
const PNG_URL = `data:image/png;base64,${btoa(String.fromCharCode(...TINY_PNG))}`;
const INK_COLOR = "#1D4ED8";

/** A 3:1 ink signature whose strokes touch the top and the bottom of their unit square. */
const INK: StampAppearance = {
  kind: "ink",
  strokes: [
    [
      { x: 0, y: 0 },
      { x: 0.5, y: 1 },
      { x: 1, y: 0 },
    ],
  ],
  color: INK_COLOR,
  strokeWidth: 1,
  aspectRatio: 3,
};

function signature(appearance: StampAppearance, overrides: Partial<SignedStamp> = {}): SignedStamp {
  return makeAnnotation<SignedStamp>({
    type: "stamp",
    rect: [100, 100, 220, 146],
    appearance,
    isSignature: true,
    rotation: 0,
    ...overrides,
  });
}

async function appearanceOps(stamp: SignedStamp): Promise<string> {
  const { ctx } = await makeTestContext();
  const built = await buildStampAppearance(ctx, stamp);
  expect(built).toBeDefined();
  return streamText(ctx.doc, built!.stream as never);
}

/** Width of `text` at 1 pt in the regular stamp font. */
async function unitWidth(text: string): Promise<number> {
  const { ctx } = await makeTestContext();
  const font = await ctx.fonts.get("Helvetica", false, false, text);
  return textWidth(font, ctx.fonts.sanitize(font, text), 1);
}

const count = (ops: string, pattern: RegExp) => ops.match(pattern)?.length ?? 0;
const textBlocks = (ops: string) => ops.match(/BT[\s\S]*?ET/g) ?? [];
const fontSizes = (ops: string) =>
  [...ops.matchAll(/ (\d+(?:\.\d+)?) Tf/g)].map((m) => Number(m[1]));

/** y values of all path points (`m` and `l` operators). */
function pathYs(ops: string): number[] {
  return [...ops.matchAll(/(-?[\d.]+) (-?[\d.]+) [ml]\n/g)].map((m) => Number(m[2]));
}

/** The fill colour set inside the first text block. */
function textColor(ops: string): number[] {
  const block = textBlocks(ops)[0] ?? "";
  const match = block.match(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) rg/);
  return match ? match.slice(1, 4).map(Number) : [];
}

describe("signing line in the stamp appearance (SL4)", () => {
  it("draws no text for a signature without a line (guard)", async () => {
    const ops = await appearanceOps(signature(INK));

    expect(count(ops, / Tj/g)).toBe(0);
  });

  it("adds Tj operators at 5 pt for the line", async () => {
    // The line needs about 150 pt at 5 pt; a box wide enough keeps one 5 pt line.
    const width = (await unitWidth(LINE)) * 5.5;
    const ops = await appearanceOps(
      signature(INK, { rect: [100, 100, 100 + width, 146], signingLine: LINE }),
    );

    expect(count(ops, / Tj/g)).toBeGreaterThan(0);
    expect(fontSizes(ops)).toContain(5);
    expect(textBlocks(ops)).toHaveLength(1);
  });

  it("keeps the line at the bottom and the ink above it", async () => {
    // A 120 × 40 box: the 3:1 ink fills it completely without a line.
    const rect: SignedStamp["rect"] = [100, 100, 220, 140];
    const plain = pathYs(await appearanceOps(signature(INK, { rect })));
    const ops = await appearanceOps(signature(INK, { rect, signingLine: LINE }));
    const signed = pathYs(ops);

    // Without the line the strokes reach the box bottom; with it they end above the line.
    expect(Math.min(...plain)).toBeLessThan(1);
    expect(Math.min(...signed)).toBeGreaterThanOrEqual(4);
    const [block] = textBlocks(ops);
    const tm = block?.match(/(-?[\d.]+) (-?[\d.]+) Tm/);
    expect(Number(tm?.[2])).toBeLessThan(Math.min(...signed));
  });

  it("scales the image signature transform into the box above the line", async () => {
    const plain = await appearanceOps(signature({ kind: "image", dataUrl: PNG_URL }));
    const ops = await appearanceOps(
      signature({ kind: "image", dataUrl: PNG_URL }, { signingLine: LINE }),
    );

    expect(plain).toContain("120 0 0 46 0 0 cm");
    const cm = ops.match(/(-?[\d.]+) 0 0 (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) cm\n\/Im0 Do/);
    expect(cm).not.toBeNull();
    const [, width, height, , y] = cm!.map(Number);
    expect(height).toBeLessThan(46);
    expect(y).toBeGreaterThan(0);
    // SL4: the box already includes the line height (placement adds it), so the image keeps the full width
    // and fills the area above the line; it is not squeezed horizontally.
    expect(width).toBeCloseTo(120, 1);
    expect(y + height).toBeCloseTo(46, 1);
  });

  it("uses the ink colour for an ink signature", async () => {
    const ops = await appearanceOps(signature(INK, { signingLine: LINE }));

    const [r, g, b] = hexToRgb(INK_COLOR);
    const color = textColor(ops);
    expect(color[0]).toBeCloseTo(r, 3);
    expect(color[1]).toBeCloseTo(g, 3);
    expect(color[2]).toBeCloseTo(b, 3);
  });

  it("uses black for an image signature", async () => {
    const ops = await appearanceOps(
      signature({ kind: "image", dataUrl: PNG_URL }, { signingLine: LINE }),
    );

    expect(textColor(ops)).toEqual([0, 0, 0]);
  });

  it("draws the line inside the rotated box", async () => {
    const ops = await appearanceOps(
      signature(INK, { signingLine: LINE, rect: [0, 0, 46, 120], rotation: 90 }),
    );

    const rotate = ops.indexOf("0 -1 1 0 23 60 cm");
    expect(rotate).toBeGreaterThanOrEqual(0);
    expect(ops.indexOf("BT")).toBeGreaterThan(rotate);
    expect(ops.lastIndexOf("Q")).toBeGreaterThan(ops.lastIndexOf("ET"));
  });

  it("shrinks the line to 4 pt when it does not fit at 5 pt", async () => {
    const width = (await unitWidth(LINE)) * 4.4;

    const ops = await appearanceOps(signature(INK, { signingLine: LINE, rect: [0, 0, width, 60] }));

    expect(fontSizes(ops)).toContain(4);
    expect(fontSizes(ops)).not.toContain(5);
    expect(textBlocks(ops)).toHaveLength(1);
  });

  it("wraps to two lines at 4 pt when one line does not fit", async () => {
    const width = (await unitWidth(LINE)) * 3.2;

    const ops = await appearanceOps(signature(INK, { signingLine: LINE, rect: [0, 0, width, 60] }));

    expect(textBlocks(ops)).toHaveLength(2);
    expect(new Set(fontSizes(ops))).toEqual(new Set([4]));
  });

  it("never draws more than two lines, even for a long name in a narrow box", async () => {
    const long = `Signed with NinoxDocumentViewer | ${"W".repeat(60)} [user-${"9".repeat(20)}] | 2026-03-04 05:06 UTC`;

    const ops = await appearanceOps(signature(INK, { signingLine: long, rect: [0, 0, 60, 40] }));

    expect(textBlocks(ops).length).toBeGreaterThan(0);
    expect(textBlocks(ops).length).toBeLessThanOrEqual(2);
    expect(fontSizes(ops).every((size) => size === 4)).toBe(true);
  });
});

// ------------------------------------------------------------------ burned page (LC9 path)

const SIZE = { width: 600, height: 800 };
const page = pdfPage("page-1", "main", 0, SIZE);

/** Decoded operators of page 0's content and of every form XObject it reaches. */
function pageOps(doc: PDFDocument): string {
  const seen = new Set<PDFObject>();
  const out: string[] = [];
  const visitStream = (value: PDFObject | undefined) => {
    const stream = value instanceof PDFRef ? doc.context.lookup(value) : value;
    if (!(stream instanceof PDFRawStream) || seen.has(stream)) return;
    seen.add(stream);
    out.push(new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode()));
    visitResources(stream.dict.lookupMaybe(PDFName.of("Resources"), PDFDict));
  };
  const visitResources = (resources: PDFDict | undefined) => {
    const xobjects = resources?.lookupMaybe(PDFName.of("XObject"), PDFDict);
    for (const [, ref] of xobjects?.entries() ?? []) visitStream(ref);
  };
  const node = doc.getPage(0).node;
  const contents = node.get(PDFName.of("Contents"));
  const list = doc.context.lookup(contents);
  if (list instanceof PDFArray) list.asArray().forEach(visitStream);
  else visitStream(contents);
  visitResources(node.Resources());
  return out.join("\n");
}

async function burned(stamp: SignedStamp): Promise<string> {
  const source = makeSource(await buildSourcePdf({ sizes: [[SIZE.width, SIZE.height]] }));
  const { bytes } = await buildPdf(
    makeModel({ pages: [page], annotations: [{ ...stamp, pageId: page.id }] }),
    new Map([["main", source]]),
    makeExportOptions({ annotations: "burnStamps" as AnnotationOutput }),
    nodeFontProvider(),
  );
  return pageOps(await PDFDocument.load(bytes, { updateMetadata: false }));
}

describe("signing line on the burned page (SL4, SL5)", { timeout: 60000 }, () => {
  it("draws no text into the page for a signature without a line (guard)", async () => {
    const ops = await burned(signature(INK, { rect: [60, 400, 180, 446] }));

    expect(count(ops, / Tj/g)).toBe(0);
  });

  it("draws the line at 5 pt into the page together with the signature", async () => {
    const width = (await unitWidth(LINE)) * 5.5;
    const ops = await burned(
      signature(INK, { rect: [60, 400, 60 + width, 446], signingLine: LINE }),
    );

    expect(count(ops, / Tj/g)).toBeGreaterThan(0);
    expect(fontSizes(ops)).toContain(5);
  });

  it("wraps the line to two 4 pt lines on the page as in the appearance", async () => {
    const width = (await unitWidth(LINE)) * 3.2;

    const ops = await burned(
      signature(INK, { rect: [60, 400, 60 + width, 460], signingLine: LINE }),
    );

    expect(textBlocks(ops)).toHaveLength(2);
    expect(new Set(fontSizes(ops))).toEqual(new Set([4]));
  });
});
