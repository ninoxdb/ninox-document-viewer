// @vitest-environment node
// pdf.js runs with its fake worker in Node; jsdom would make it try a real Worker.
/**
 * spec-edit-flatten-upload EF6-EF10: stamps the viewer writes into a PDF carry a private
 * `/NdvStamp` JSON payload and come back as editable `StampAnnotation`s on the next open. Invalid
 * payloads and stamps without the key stay drawn by pdf.js (not imported). Runs the viewer's
 * import path: pdf.js items + pdf-lib extras → `importPageAnnotations` → `buildPdf`.
 */
import { PDFDocument, PDFHexString, PDFName, PDFString, type PDFDict } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { buildSourcePdf, pdfPage, TINY_PNG } from "../../../tests/fixtures/export/builders";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import {
  makeAnnotation,
  makeExportOptions,
  makeModel,
  makeSource,
} from "../../../tests/fixtures/factories";
import type { DocumentModel, SourceFile, StampAnnotation } from "../model/types";
import { importPageAnnotations, readAnnotationExtras } from "../pdf/importAnnotations";
import { buildPdf } from "./buildPdf";

const SIZE = { width: 600, height: 800 };
const page = pdfPage("page-1", "main", 0, SIZE);
const PNG_URL = `data:image/png;base64,${btoa(String.fromCharCode(...TINY_PNG))}`;
const ANNA = { author: "Anna Berg", authorId: "u-anna" };

function stamp(
  id: string,
  rect: [number, number, number, number],
  fields: Pick<StampAnnotation, "appearance" | "isSignature" | "rotation">,
): StampAnnotation {
  return makeAnnotation<StampAnnotation>({
    type: "stamp",
    id,
    pageId: page.id,
    rect,
    ...ANNA,
    ...fields,
  });
}

/** One text stamp, one image stamp, one ink stamp and one ink signature (EF9). */
function fourStamps(): StampAnnotation[] {
  return [
    stamp("stamp-text", [60, 600, 220, 650], {
      appearance: {
        kind: "text",
        label: "APPROVED",
        subLabel: "Anna, 01.01.2026",
        color: "#15803D",
      },
      isSignature: false,
      rotation: 90,
    }),
    stamp("stamp-image", [260, 600, 320, 660], {
      appearance: { kind: "image", dataUrl: PNG_URL },
      isSignature: false,
      rotation: 15,
    }),
    stamp("stamp-ink", [60, 400, 180, 460], {
      appearance: {
        kind: "ink",
        strokes: [
          [
            { x: 0, y: 0.5 },
            { x: 0.3, y: 0.1 },
            { x: 1, y: 0.4 },
          ],
        ],
        color: "#1D4ED8",
        strokeWidth: 1.5,
        aspectRatio: 2,
      },
      isSignature: false,
      rotation: 0,
    }),
    stamp("stamp-signature", [260, 400, 380, 440], {
      appearance: {
        kind: "ink",
        strokes: [
          [
            { x: 0, y: 0.2 },
            { x: 0.5, y: 0.8 },
            { x: 1, y: 0.3 },
          ],
        ],
        color: "#000000",
        strokeWidth: 2,
        aspectRatio: 3,
      },
      isSignature: true,
      rotation: 0,
    }),
  ];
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
  const items = await pdfJsItems(bytes);
  const extras = await readAnnotationExtras(bytes);
  const imported = importPageAnnotations(items, page.id, page, extras);
  return { items, extras, imported };
}

async function exportModel(model: DocumentModel, source: SourceFile): Promise<Uint8Array> {
  const { bytes } = await buildPdf(
    model,
    new Map([["main", source]]),
    makeExportOptions(),
    nodeFontProvider(),
  );
  return bytes;
}

async function stampDicts(bytes: Uint8Array): Promise<PDFDict[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return annotDicts(doc, 0).filter((d) => subtypeOf(d) === "Stamp");
}

function text(dict: PDFDict, key: string): string | undefined {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : undefined;
}

async function writtenFourStamps() {
  const source = makeSource(await buildSourcePdf({ sizes: [[SIZE.width, SIZE.height]] }));
  const bytes = await exportModel(makeModel({ pages: [page], annotations: fourStamps() }), source);
  return bytes;
}

const stamps = (list: { type: string }[]) =>
  list.filter((a): a is StampAnnotation => a.type === "stamp");

describe("EF6 /NdvStamp is written for every stamp", () => {
  it("adds a v1 JSON payload with appearance, isSignature and rotation to each /Stamp", async () => {
    const dicts = await stampDicts(await writtenFourStamps());

    expect(dicts).toHaveLength(4);
    const payloads = dicts.map((d) => JSON.parse(text(d, "NdvStamp") ?? "null"));
    for (const payload of payloads) {
      expect(payload).toMatchObject({ v: 1 });
      expect(typeof payload.isSignature).toBe("boolean");
      expect(Number.isFinite(payload.rotation)).toBe(true);
    }
    expect(payloads.map((p) => p.appearance)).toEqual(
      expect.arrayContaining(fourStamps().map((s) => s.appearance)),
    );
  });
});

describe("EF7/EF9 round trip", () => {
  it("re-imports text, image, ink and signature stamps with their appearance, flags and author", async () => {
    const { imported } = await open(await writtenFourStamps());

    const back = stamps(imported.annotations);
    expect(back.map((s) => s.id).sort()).toEqual(
      fourStamps()
        .map((s) => s.id)
        .sort(),
    );
    for (const original of fourStamps()) {
      const copy = back.find((s) => s.id === original.id)!;
      expect(copy.appearance).toEqual(original.appearance);
      expect(copy.isSignature).toBe(original.isSignature);
      expect(copy.rotation).toBe(original.rotation);
      expect(copy.author).toBe(ANNA.author);
      expect(copy.authorId).toBe(ANNA.authorId);
      copy.rect.forEach((value, i) =>
        expect(Math.abs(value - original.rect[i])).toBeLessThan(0.01),
      );
    }
  });

  it("lists the re-imported stamps in importedIds so pdf.js no longer draws them", async () => {
    const { items, imported } = await open(await writtenFourStamps());

    const stampItemIds = (items as { id: string; annotationType?: number; subtype?: string }[])
      .filter((item) => item.subtype === "Stamp")
      .map((item) => item.id);
    expect(stampItemIds).toHaveLength(4);
    expect(imported.importedIds).toEqual(expect.arrayContaining(stampItemIds));
  });

  it("writes exactly one /Stamp per stamp when the re-imported model is exported again", async () => {
    const first = await writtenFourStamps();
    const { imported } = await open(first);
    expect(stamps(imported.annotations)).toHaveLength(4);
    const model = makeModel({ pages: [page], annotations: imported.annotations });

    const second = await exportModel(
      model,
      makeSource(first, { importedIds: imported.importedIds }),
    );

    expect(await stampDicts(second)).toHaveLength(4);
  });

  it("EF8: a viewer stamp with /NdvStamp is not foreign", async () => {
    const { extras } = await open(await writtenFourStamps());

    const stampExtras = [...extras.values()].filter((e) => e.subtype === "Stamp");
    expect(stampExtras).toHaveLength(4);
    expect(stampExtras.every((e) => !e.foreign)).toBe(true);
  });
});

// ------------------------------------------------------------ hand-built /Stamp dictionaries

interface RawStamp {
  nm: string;
  /** Raw `/NdvStamp` string, or undefined to omit the key. */
  payload?: string;
  flags?: number;
  opacity?: number;
}

/** One-page PDF with `/Stamp` annotations that have an `/AP /N`, as another writer would emit. */
async function rawStampPdf(entries: RawStamp[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const pdfPageObj = doc.addPage([SIZE.width, SIZE.height]);
  entries.forEach((entry, i) => {
    const rect = [50 + i * 60, 600, 100 + i * 60, 650];
    const ap = doc.context.register(
      doc.context.stream("0 0 1 rg 0 0 50 50 re f", {
        Type: "XObject",
        Subtype: "Form",
        BBox: [0, 0, 50, 50],
      }),
    );
    const dict = doc.context.obj({
      Type: "Annot",
      Subtype: "Stamp",
      Rect: rect,
      F: entry.flags ?? 4,
      AP: { N: ap },
      ...(entry.opacity !== undefined ? { CA: entry.opacity } : {}),
    });
    dict.set(PDFName.of("NM"), PDFHexString.fromText(entry.nm));
    dict.set(PDFName.of("T"), PDFHexString.fromText(ANNA.author));
    dict.set(PDFName.of("NdvAuthorId"), PDFHexString.fromText(ANNA.authorId));
    if (entry.payload !== undefined)
      dict.set(PDFName.of("NdvStamp"), PDFHexString.fromText(entry.payload));
    pdfPageObj.node.addAnnot(doc.context.register(dict));
  });
  return doc.save({ useObjectStreams: false });
}

const valid = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    v: 1,
    appearance: { kind: "text", label: "OK", color: "#15803D" },
    isSignature: false,
    rotation: 0,
    ...overrides,
  });

describe("EF7 payload validation", () => {
  it("imports a valid payload with the locked flag (/F bit 8) and /CA opacity", async () => {
    const { items, imported } = await open(
      await rawStampPdf([{ nm: "good", payload: valid(), flags: 4 | 128, opacity: 0.4 }]),
    );

    const [only] = stamps(imported.annotations);
    expect(only).toMatchObject({
      id: "good",
      type: "stamp",
      author: ANNA.author,
      authorId: ANNA.authorId,
      locked: true,
      opacity: 0.4,
      appearance: { kind: "text", label: "OK", color: "#15803D" },
      isSignature: false,
      rotation: 0,
    });
    expect(imported.importedIds).toContain((items[0] as { id: string }).id);
  });

  const MIB = 1024 * 1024;
  it.each([
    ["no /NdvStamp (EF10)", undefined],
    ["malformed JSON", "{not json"],
    ["v 2", valid({ v: 2 })],
    [
      "v missing",
      JSON.stringify({
        appearance: { kind: "text", label: "OK", color: "#000000" },
        isSignature: false,
        rotation: 0,
      }),
    ],
    ["unknown appearance kind", valid({ appearance: { kind: "svg", markup: "<svg/>" } })],
    ["text appearance without label", valid({ appearance: { kind: "text", color: "#000000" } })],
    ["isSignature not boolean", valid({ isSignature: "yes" })],
    ["rotation not finite", valid({ rotation: "90" })],
    [
      "javascript: dataUrl",
      valid({ appearance: { kind: "image", dataUrl: "javascript:alert(1)" } }),
    ],
    [
      "svg data URL",
      valid({ appearance: { kind: "image", dataUrl: "data:image/svg+xml;base64,PHN2Zy8+" } }),
    ],
    [
      "gif data URL",
      valid({ appearance: { kind: "image", dataUrl: "data:image/gif;base64,R0lGODlh" } }),
    ],
    [
      "payload over 1 MiB",
      valid({
        appearance: { kind: "image", dataUrl: `data:image/png;base64,${"A".repeat(MIB + 16)}` },
      }),
    ],
  ])("leaves a stamp with %s to pdf.js", async (_label, payload) => {
    const { items, imported } = await open(await rawStampPdf([{ nm: "s", payload }]));

    expect(stamps(imported.annotations)).toEqual([]);
    expect(imported.importedIds).not.toContain((items[0] as { id: string }).id);
  });

  it("accepts a jpeg data URL image payload", async () => {
    const { imported } = await open(
      await rawStampPdf([
        {
          nm: "jpeg",
          payload: valid({
            appearance: { kind: "image", dataUrl: "data:image/jpeg;base64,/9j/4AAQ" },
          }),
        },
      ]),
    );

    expect(stamps(imported.annotations).map((s) => s.id)).toEqual(["jpeg"]);
  });

  it("EF8: a hand-built stamp with /AP and /NdvStamp is not reported foreign", async () => {
    const bytes = await rawStampPdf([{ nm: "good", payload: valid() }]);

    const extras = await readAnnotationExtras(bytes);

    expect([...extras.values()].map((e) => e.foreign ?? false)).toEqual([false]);
  });
});
