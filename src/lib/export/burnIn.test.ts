// @vitest-environment node
/**
 * Spec LC9 (live-check batch 1): the mixed export that burns stamps and signatures into the page
 * content while every other annotation stays embedded, and records the burned `/NM` ids in the
 * private catalog key `/NdvBurned` (at most 1 000 ids, each at most 64 characters).
 *
 * The spec leaves the export option open; these tests assume a third value of
 * `PdfExportOptions.annotations` (see {@link BURN_STAMPS}), next to "include" and "flatten".
 */
import {
  PDFArray,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  type PDFDict,
} from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildSourcePdf, pdfPage } from "../../../tests/fixtures/export/builders";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import {
  makeAnnotation,
  makeExportOptions,
  makeInk,
  makeModel,
  makeSource,
  makeSquare,
} from "../../../tests/fixtures/factories";
import type { AnnotationOutput, DocumentModel, StampAnnotation } from "../model/types";
import { buildPdf } from "./buildPdf";

/** Assumed name of the mixed mode (clarification A1-1); the only place to rename it. */
const BURN_STAMPS = "burnStamps" as AnnotationOutput;

const SIZE = { width: 600, height: 800 };
const page = pdfPage("page-1", "main", 0, SIZE);

function inkStamp(id: string, isSignature: boolean, y = 400): StampAnnotation {
  return makeAnnotation<StampAnnotation>({
    type: "stamp",
    id,
    pageId: page.id,
    rect: [60, y, 180, y + 40],
    author: "Anna Berg",
    authorId: "u-anna",
    isSignature,
    rotation: 0,
    appearance: {
      kind: "ink",
      strokes: [
        [
          { x: 0, y: 0.5 },
          { x: 0.5, y: 0.9 },
          { x: 1, y: 0.2 },
        ],
      ],
      color: "#1D4ED8",
      strokeWidth: 1.5,
      aspectRatio: 3,
    },
  });
}

/** A stamp, a signature, a square and an ink annotation on page 1. */
function mixedModel(): DocumentModel {
  return makeModel({
    pages: [page],
    annotations: [
      inkStamp("stamp-1", false, 600),
      inkStamp("signature-1", true, 400),
      makeSquare({ id: "square-1", pageId: page.id, rect: [300, 300, 400, 400] }),
      makeInk({ id: "ink-1", pageId: page.id }),
    ],
  });
}

async function exportWith(model: DocumentModel, annotations: AnnotationOutput) {
  const source = makeSource(await buildSourcePdf({ sizes: [[SIZE.width, SIZE.height]] }));
  const { bytes } = await buildPdf(
    model,
    new Map([["main", source]]),
    makeExportOptions({ annotations }),
    nodeFontProvider(),
  );
  return PDFDocument.load(bytes, { updateMetadata: false });
}

function nm(dict: PDFDict): string | undefined {
  const value = dict.lookup(PDFName.of("NM"));
  return value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : undefined;
}

/** The `/NdvBurned` ids of the catalog, or undefined when the key is missing. */
function burnedIds(doc: PDFDocument): string[] | undefined {
  const array = doc.catalog.lookupMaybe(PDFName.of("NdvBurned"), PDFArray);
  if (!array) return undefined;
  return array.asArray().map((item) => {
    const value = doc.context.lookup(item);
    return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : "";
  });
}

/** Total decoded length of page 0's content streams (burn-in draws into them). */
function contentLength(doc: PDFDocument): number {
  const contents = doc.getPage(0).node.lookup(PDFName.of("Contents"));
  const streams =
    contents instanceof PDFArray
      ? contents.asArray().map((ref) => doc.context.lookup(ref))
      : [contents];
  return streams.reduce<number>(
    (sum, s) => sum + (s instanceof PDFRawStream ? s.getContentsSize() : 0),
    0,
  );
}

describe("LC9 mixed export (burn stamps and signatures)", { timeout: 60000 }, () => {
  it("draws stamps and signatures into the page and leaves no stamp annotation", async () => {
    const included = await exportWith(mixedModel(), "include");
    const burned = await exportWith(mixedModel(), BURN_STAMPS);

    expect(annotDicts(burned, 0).filter((d) => subtypeOf(d) === "Stamp")).toEqual([]);
    expect(contentLength(burned)).toBeGreaterThan(contentLength(included));
  });

  it("keeps every other annotation embedded with its /NM id", async () => {
    const burned = await exportWith(mixedModel(), BURN_STAMPS);

    const others = annotDicts(burned, 0).filter((d) => subtypeOf(d) !== "Popup");
    expect(others.map(subtypeOf).sort()).toEqual(["Ink", "Square"]);
    expect(others.map(nm).sort()).toEqual(["ink-1", "square-1"]);
  });

  it("lists the burned ids in /NdvBurned and no id of an annotation that stays", async () => {
    const burned = await exportWith(mixedModel(), BURN_STAMPS);

    expect(burnedIds(burned)?.sort()).toEqual(["signature-1", "stamp-1"]);
  });

  it("writes no /NdvBurned key when nothing is burned (guard: include mode)", async () => {
    const included = await exportWith(mixedModel(), "include");

    expect(burnedIds(included)).toBeUndefined();
  });

  it("keeps the ids of earlier saves after the new ones", async () => {
    const first = await exportWith(
      makeModel({ pages: [page], annotations: [inkStamp("stamp-old", false)] }),
      BURN_STAMPS,
    );
    const { bytes } = await buildPdf(
      makeModel({ pages: [page], annotations: [inkStamp("stamp-new", false)] }),
      new Map([["main", makeSource(await first.save())]]),
      makeExportOptions({ annotations: BURN_STAMPS }),
      nodeFontProvider(),
    );

    expect(burnedIds(await PDFDocument.load(bytes, { updateMetadata: false }))).toEqual([
      "stamp-new",
      "stamp-old",
    ]);
  });

  it("caps /NdvBurned at 1 000 ids", async () => {
    const stamps = Array.from({ length: 1001 }, (_, i) => inkStamp(`stamp-${i}`, false, 10));
    const burned = await exportWith(makeModel({ pages: [page], annotations: stamps }), BURN_STAMPS);

    const ids = burnedIds(burned);
    expect(ids).toBeDefined();
    expect(ids!.length).toBeGreaterThan(0);
    expect(ids!.length).toBeLessThanOrEqual(1000);
  });

  it("lists no id longer than 64 characters", async () => {
    const long = "x".repeat(65);
    const model = makeModel({
      pages: [page],
      annotations: [inkStamp(long, false), inkStamp("short-id", true, 600)],
    });

    const ids = burnedIds(await exportWith(model, BURN_STAMPS));

    expect(ids).toContain("short-id");
    expect(ids).not.toContain(long);
    for (const id of ids ?? []) expect(id.length).toBeLessThanOrEqual(64);
  });

  it("keeps a stamp with a review status and a reply as an annotation (C3)", async () => {
    const stamp = {
      ...inkStamp("stamp-thread", false),
      status: "accepted" as const,
      replies: [
        { id: "reply-1", author: "Ben", contents: "Ok?", createdAt: "2026-11-08T10:00:00Z" },
      ],
    };
    const burned = await exportWith(
      makeModel({ pages: [page], annotations: [stamp] }),
      BURN_STAMPS,
    );

    expect(burnedIds(burned)).toBeUndefined();
    expect(
      annotDicts(burned, 0)
        .filter((d) => subtypeOf(d) === "Stamp")
        .map(nm),
    ).toEqual(["stamp-thread"]);
  });

  it("burns a stamp whose only /IRT child is a review status, and drops the marker (C3)", async () => {
    const stamp = { ...inkStamp("stamp-status", false), status: "accepted" as const };
    const burned = await exportWith(
      makeModel({ pages: [page], annotations: [stamp] }),
      BURN_STAMPS,
    );

    expect(burnedIds(burned)).toEqual(["stamp-status"]);
    expect(annotDicts(burned, 0).filter((d) => subtypeOf(d) !== "Popup")).toEqual([]);
  });
});
