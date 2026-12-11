// @vitest-environment node
// pdf.js runs with its fake worker in Node; jsdom would make it try a real Worker.
/**
 * Spec LC9 "Burned ids": PDF annotations whose `/NM` is listed in the catalog key `/NdvBurned`
 * are already drawn into the page, so the viewer's import path (pdf.js items + pdf-lib extras →
 * `importPageAnnotations`) drops them: they are not editable and pdf.js does not draw them a
 * second time. Annotations with other ids are imported as before.
 */
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { buildSourcePdf, pdfPage } from "../../../tests/fixtures/export/builders";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import {
  makeAnnotation,
  makeExportOptions,
  makeModel,
  makeSource,
  makeSquare,
} from "../../../tests/fixtures/factories";
import { buildPdf } from "../export/buildPdf";
import type { StampAnnotation } from "../model/types";
import { importPageAnnotations, readAnnotationExtras } from "./importAnnotations";

const SIZE = { width: 600, height: 800 };
const page = pdfPage("page-1", "main", 0, SIZE);

function inkStamp(id: string, y: number): StampAnnotation {
  return makeAnnotation<StampAnnotation>({
    type: "stamp",
    id,
    pageId: page.id,
    rect: [60, y, 180, y + 40],
    author: "Anna Berg",
    authorId: "u-anna",
    isSignature: false,
    rotation: 0,
    appearance: {
      kind: "ink",
      strokes: [
        [
          { x: 0, y: 0.5 },
          { x: 1, y: 0.2 },
        ],
      ],
      color: "#000000",
      strokeWidth: 2,
      aspectRatio: 3,
    },
  });
}

/**
 * A viewer-written PDF with two stamps (`/NdvStamp`, so they re-import as stamps) and a square,
 * and `burned` written to the catalog's `/NdvBurned`, as a half-failed save or an old client
 * could leave it.
 */
async function pdfWithBurned(burned: string[] | null): Promise<Uint8Array> {
  const source = makeSource(await buildSourcePdf({ sizes: [[SIZE.width, SIZE.height]] }));
  const model = makeModel({
    pages: [page],
    annotations: [
      inkStamp("stamp-burned", 600),
      inkStamp("stamp-live", 400),
      makeSquare({ id: "square-burned", pageId: page.id, rect: [300, 300, 400, 400] }),
      makeSquare({ id: "square-live", pageId: page.id, rect: [300, 100, 400, 200] }),
    ],
  });
  const { bytes } = await buildPdf(
    model,
    new Map([["main", source]]),
    makeExportOptions(),
    nodeFontProvider(),
  );
  if (!burned) return bytes;
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  doc.catalog.set(PDFName.of("NdvBurned"), doc.context.obj(burned.map((id) => PDFString.of(id))));
  return doc.save({ useObjectStreams: false });
}

async function pdfJsItems(bytes: Uint8Array): Promise<unknown[]> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    return await (await (await task.promise).getPage(1)).getAnnotations();
  } finally {
    await task.destroy();
  }
}

/** Opens page 0 of `bytes` like the viewer does. */
async function open(bytes: Uint8Array) {
  const items = (await pdfJsItems(bytes)) as Array<{ id: string; subtype?: string }>;
  const extras = await readAnnotationExtras(bytes);
  const imported = importPageAnnotations(items, page.id, page, extras);
  return { items, imported };
}

describe("LC9 import drops annotations with a burned id", { timeout: 30000 }, () => {
  it("imports all four annotations without /NdvBurned (guard)", async () => {
    const { imported } = await open(await pdfWithBurned(null));

    expect(imported.annotations.map((a) => a.id).sort()).toEqual([
      "square-burned",
      "square-live",
      "stamp-burned",
      "stamp-live",
    ]);
  });

  it("drops a stamp whose /NM is listed in /NdvBurned and keeps the other stamp", async () => {
    const { imported } = await open(await pdfWithBurned(["stamp-burned"]));

    const ids = imported.annotations.map((a) => a.id);
    expect(ids).not.toContain("stamp-burned");
    expect(ids).toEqual(expect.arrayContaining(["stamp-live", "square-burned", "square-live"]));
  });

  it("drops any annotation type with a burned id", async () => {
    const { imported } = await open(await pdfWithBurned(["square-burned"]));

    const ids = imported.annotations.map((a) => a.id);
    expect(ids).not.toContain("square-burned");
    expect(ids).toEqual(expect.arrayContaining(["stamp-burned", "stamp-live", "square-live"]));
  });

  it("hides a dropped annotation from pdf.js so it is not drawn a second time", async () => {
    const { items, imported } = await open(await pdfWithBurned(["stamp-burned", "square-burned"]));

    // pdf.js lists both stamps; the burned one is the one whose rect is higher on the page.
    const stampItems = items.filter((i) => i.subtype === "Stamp") as Array<{
      id: string;
      rect: number[];
    }>;
    const burnedStamp = stampItems.find((i) => i.rect[1] >= 590)!;
    expect(burnedStamp).toBeDefined();
    expect(imported.importedIds).toContain(burnedStamp.id);
    expect(imported.annotations.map((a) => a.id).sort()).toEqual(["square-live", "stamp-live"]);
  });

  it("ignores a malformed /NdvBurned value (not an array) and imports everything", async () => {
    const bytes = await pdfWithBurned(null);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    doc.catalog.set(PDFName.of("NdvBurned"), PDFString.of("stamp-burned"));
    const { imported } = await open(await doc.save({ useObjectStreams: false }));

    expect(imported.annotations).toHaveLength(4);
  });
});
