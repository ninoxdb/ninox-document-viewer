// @vitest-environment node
// pdf.js runs with its fake worker in Node; jsdom would make it try a real Worker.
/**
 * Spec sign-record SL5 (PDF side): `signingLine` survives the PDF embed (`/NdvStamp`) and the
 * import (`stampEntry`). From an untrusted PDF a value longer than 300 characters is dropped and the
 * stamp is still imported (`stampEntry` must not reject the whole payload for it).
 */
import { PDFDocument, PDFName, PDFString, type PDFDict } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { buildSourcePdf, pdfPage } from "../../../tests/fixtures/export/builders";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import {
  makeAnnotation,
  makeExportOptions,
  makeModel,
  makeSource,
} from "../../../tests/fixtures/factories";
import type { StampAnnotation } from "../model/types";
import { importPageAnnotations, readAnnotationExtras } from "../pdf/importAnnotations";
import { buildPdf } from "./buildPdf";

type SignedStamp = StampAnnotation & { signingLine?: string };

const SIZE = { width: 600, height: 800 };
const page = pdfPage("page-1", "main", 0, SIZE);
const LINE = "Signed with NinoxDocumentViewer | Anna Berg [u-anna] | 2026-03-04 05:06 UTC";
const APPEARANCE: StampAnnotation["appearance"] = {
  kind: "ink",
  strokes: [
    [
      { x: 0, y: 0.2 },
      { x: 1, y: 0.8 },
    ],
  ],
  color: "#000000",
  strokeWidth: 2,
  aspectRatio: 3,
};

function signature(signingLine?: string): SignedStamp {
  return makeAnnotation<SignedStamp>({
    type: "stamp",
    id: "sig-1",
    pageId: page.id,
    rect: [260, 400, 380, 446],
    appearance: APPEARANCE,
    isSignature: true,
    rotation: 0,
    ...(signingLine === undefined ? {} : { signingLine }),
  });
}

async function exported(stamp: SignedStamp): Promise<Uint8Array> {
  const source = makeSource(await buildSourcePdf({ sizes: [[SIZE.width, SIZE.height]] }));
  const { bytes } = await buildPdf(
    makeModel({ pages: [page], annotations: [stamp] }),
    new Map([["main", source]]),
    makeExportOptions(),
    nodeFontProvider(),
  );
  return bytes;
}

async function reopen(bytes: Uint8Array): Promise<SignedStamp[]> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    const items = await (await (await task.promise).getPage(1)).getAnnotations();
    const extras = await readAnnotationExtras(bytes);
    return importPageAnnotations(items, page.id, page, extras).annotations.filter(
      (a): a is SignedStamp => a.type === "stamp",
    );
  } finally {
    await task.destroy();
  }
}

/** Rewrites the `/NdvStamp` payload of the only stamp, like a foreign or tampered PDF would. */
async function withPayload(bytes: Uint8Array, payload: Record<string, unknown>) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const dict: PDFDict = annotDicts(doc, 0).find((d) => subtypeOf(d) === "Stamp")!;
  dict.set(PDFName.of("NdvStamp"), PDFString.of(JSON.stringify(payload)));
  return doc.save({ useObjectStreams: false });
}

const payload = (signingLine: unknown) => ({
  v: 1,
  appearance: APPEARANCE,
  isSignature: true,
  rotation: 0,
  signingLine,
});

describe("signingLine through PDF embed and import (SL5)", { timeout: 60000 }, () => {
  it("re-imports the line of an embedded signature", async () => {
    const [back] = await reopen(await exported(signature(LINE)));

    expect(back?.id).toBe("sig-1");
    expect(back.signingLine).toBe(LINE);
  });

  it("re-imports a signature without a line without the field (guard)", async () => {
    const [back] = await reopen(await exported(signature()));

    expect(back?.id).toBe("sig-1");
    expect(back.signingLine).toBeUndefined();
  });

  it("keeps a foreign line of exactly 300 characters", async () => {
    const value = "x".repeat(300);
    const bytes = await withPayload(await exported(signature()), payload(value));

    const [back] = await reopen(bytes);

    expect(back?.signingLine).toBe(value);
  });

  it("drops a foreign line over 300 characters and still imports the stamp", async () => {
    const bytes = await withPayload(await exported(signature()), payload("x".repeat(301)));

    const stamps = await reopen(bytes);

    expect(stamps).toHaveLength(1);
    expect(stamps[0].appearance).toEqual(APPEARANCE);
    expect(stamps[0].signingLine).toBeUndefined();
  });

  it("drops a foreign line that is not a string and still imports the stamp", async () => {
    const bytes = await withPayload(await exported(signature()), payload(42));

    const stamps = await reopen(bytes);

    expect(stamps).toHaveLength(1);
    expect(stamps[0].signingLine).toBeUndefined();
  });
});
