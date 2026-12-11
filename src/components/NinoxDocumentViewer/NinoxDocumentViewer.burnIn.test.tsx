/**
 * Spec LC8 and LC9 (live-check batch 1), viewer handle:
 * - LC8 `versionThumbnail()`: a `data:image/jpeg;base64,…` string of at most 6 000 characters,
 *   page 1 with the longest side 96 px, for pdf, image and converted Office; nothing for text, and
 *   nothing for a PDF opened with a password (an owner-password-only PDF still gets one).
 * - LC9 burn-in export: stamps and signatures drawn into a PDF (other annotations embedded,
 *   `/NdvBurned` lists the drawn ids), images keep their format and pixel size, every export
 *   re-derives from the opened source (one drawn stamp after a mid-session save), and stored
 *   `.xfdf` annotations with a burned id are dropped on open.
 *
 * The spec leaves the name of the burn-in export on the handle open; {@link burnIn} is the only
 * place that names it (clarification A1-2).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
} from "@cantoo/pdf-lib";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildOwnerEncryptedPdf } from "../../../tests/fixtures/dataSafetyPdfs";
import {
  loadSampleDocx,
  makeJpegBytes,
  makePngBytes,
} from "../../../tests/fixtures/docx/factories";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import { makeAnnotation, makeSquare } from "../../../tests/fixtures/factories";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import { addAnnotations } from "../../lib/model/mutations";
import * as rasterize from "../../lib/pdf/rasterize.browser";
import type { StampAnnotation } from "../../lib/model/types";
import {
  flush,
  makePdf,
  openDialog,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import type { NinoxDocumentViewerHandle, NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

const THUMB = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

const ENCRYPTED_PDF = new Uint8Array(
  readFileSync(resolve(import.meta.dirname, "../../../tests/fixtures/documents/encrypted.pdf")),
);
/** Fixture-only password of `tests/fixtures/documents/encrypted.pdf`. */
const ENCRYPTED_FIXTURE_PASSWORD = "test";

/** Handle methods added by spec LC8/LC9; declared loosely so the file compiles before they exist. */
type LcHandle = NinoxDocumentViewerHandle & {
  versionThumbnail?: () => Promise<string | undefined>;
  exportBurnedIn?: () => Promise<Uint8Array>;
};

const thumbnail = (viewer: RenderedViewer) => {
  const handle = viewer.handle as LcHandle;
  expect(handle.versionThumbnail, "handle.versionThumbnail()").toBeTypeOf("function");
  return handle.versionThumbnail!();
};

/** The burn-in export of the handle (assumed name, clarification A1-2). */
const burnIn = (viewer: RenderedViewer) => {
  const handle = viewer.handle as LcHandle;
  expect(handle.exportBurnedIn, "handle.exportBurnedIn()").toBeTypeOf("function");
  return handle.exportBurnedIn!();
};

/** Canvas encodings seen by the test: type, quality and the canvas size at encoding time. */
interface Encoding {
  type: string | undefined;
  quality: unknown;
  width: number;
  height: number;
}
let encodings: Encoding[] = [];
const canvasProto = HTMLCanvasElement.prototype;
const originalToDataUrl = canvasProto.toDataURL;
const originalToBlob = canvasProto.toBlob;

beforeEach(() => {
  encodings = [];
  canvasProto.toDataURL = function (this: HTMLCanvasElement, type?: string, quality?: number) {
    encodings.push({ type, quality, width: this.width, height: this.height });
    return originalToDataUrl.call(this, type, quality);
  };
  canvasProto.toBlob = function (
    this: HTMLCanvasElement,
    callback: BlobCallback,
    type?: string,
    quality?: number,
  ) {
    encodings.push({ type, quality, width: this.width, height: this.height });
    return originalToBlob.call(this, callback, type, quality);
  };
});

afterEach(() => {
  canvasProto.toDataURL = originalToDataUrl;
  canvasProto.toBlob = originalToBlob;
  vi.restoreAllMocks();
});

async function open(
  file: NonNullable<NinoxDocumentViewerProps["file"]>,
  props: Partial<NinoxDocumentViewerProps> = {},
) {
  const viewer = await renderViewer({ file, ...props });
  await flush(100);
  return viewer;
}

/** Opens `encrypted.pdf` through the password dialog. */
async function openWithPassword(): Promise<RenderedViewer> {
  const viewer = await renderViewer({ file: { bytes: ENCRYPTED_PDF, name: "secret.pdf" } });
  await waitFor(() => expect(viewer.store.getState().password).not.toBeNull());
  const input = openDialog().querySelector<HTMLInputElement>("input[type=password]")!;
  fireEvent.change(input, { target: { value: ENCRYPTED_FIXTURE_PASSWORD } });
  fireEvent.submit(input.closest("form")!);
  await waitFor(() => expect(viewer.store.getState().status).toBe("ready"), { timeout: 8000 });
  await flush(100);
  return viewer;
}

function inkStamp(id: string, pageId: string, isSignature = false): StampAnnotation {
  return makeAnnotation<StampAnnotation>({
    type: "stamp",
    id,
    pageId,
    rect: [60, 400, 180, 440],
    author: "Anna Berg",
    authorId: "u-anna",
    isSignature,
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

/** C3: a stamp with a comment thread (one reply) and a plain stamp on page 0. */
function addThreadedAndPlainStamp(viewer: RenderedViewer) {
  act(() =>
    viewer.store.getState().commit((d) =>
      addAnnotations(d, [
        {
          ...inkStamp("threaded", d.pages[0].id),
          replies: [
            {
              id: "reply-1",
              author: "Ben",
              contents: "Approved?",
              createdAt: "2026-11-08T10:00:00Z",
            },
          ],
        },
        { ...inkStamp("plain", d.pages[0].id), rect: [60, 500, 180, 540] },
      ]),
    ),
  );
}

/** Adds a stamp (or signature) and a square to page 0 through the store. */
function addStampAndSquare(viewer: RenderedViewer, stampId = "stamp-1", squareId = "square-1") {
  act(() =>
    viewer.store
      .getState()
      .commit((d) =>
        addAnnotations(d, [
          inkStamp(stampId, d.pages[0].id),
          makeSquare({ id: squareId, pageId: d.pages[0].id, rect: [300, 300, 400, 400] }),
        ]),
      ),
  );
}

function addSquare(viewer: RenderedViewer, id: string) {
  act(() =>
    viewer.store
      .getState()
      .commit((d) =>
        addAnnotations(d, [makeSquare({ id, pageId: d.pages[0].id, rect: [300, 100, 400, 200] })]),
      ),
  );
}

function text(value: unknown): string {
  return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : "";
}

const nmOf = (dict: { get(key: PDFName): unknown }) => text(dict.get(PDFName.of("NM")));

function burnedIds(doc: PDFDocument): string[] | undefined {
  const array = doc.catalog.lookupMaybe(PDFName.of("NdvBurned"), PDFArray);
  return array?.asArray().map((item) => text(doc.context.lookup(item)));
}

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

const jpegEncodings = () => encodings.filter((e) => e.type === "image/jpeg");

describe("LC8 versionThumbnail()", { timeout: 30000 }, () => {
  it("returns a JPEG data URL of at most 6 000 characters for a PDF", async () => {
    const viewer = await open({ bytes: await makePdf(2), name: "doc.pdf" });

    const thumb = await thumbnail(viewer);

    expect(thumb).toMatch(THUMB);
    expect(thumb!.length).toBeLessThanOrEqual(6000);
  });

  it("encodes page 1 with the longest side 96 px at JPEG quality about 0.6", async () => {
    const viewer = await open({ bytes: await makePdf(2), name: "doc.pdf" });
    encodings = [];

    await thumbnail(viewer);

    const thumbs = jpegEncodings().filter((e) => Math.max(e.width, e.height) === 96);
    expect(thumbs.length).toBeGreaterThan(0);
    // makePdf pages are 600 × 800: portrait, so the height is the long side.
    expect(thumbs[0].height).toBe(96);
    expect(thumbs[0].width).toBe(72);
    expect(Number(thumbs[0].quality)).toBeGreaterThanOrEqual(0.5);
    expect(Number(thumbs[0].quality)).toBeLessThanOrEqual(0.7);
  });

  it("returns a thumbnail for an image", async () => {
    vi.mocked(createImageBitmap).mockResolvedValueOnce({
      width: 300,
      height: 200,
      close: () => undefined,
    } as unknown as ImageBitmap);
    const viewer = await open({ bytes: makePngBytes(), name: "scan.png" });
    expect(viewer.store.getState().mode).toBe("image");
    encodings = [];

    const thumb = await thumbnail(viewer);

    expect(thumb).toMatch(THUMB);
    expect(jpegEncodings().some((e) => e.width === 96 && e.height === 64)).toBe(true);
  });

  it("returns a thumbnail for a converted Office document", async () => {
    const viewer = await open({ bytes: loadSampleDocx(), name: "Letter.docx" });
    await waitFor(() => expect(viewer.store.getState().status).toBe("ready"));

    expect(await thumbnail(viewer)).toMatch(THUMB);
  });

  it("returns undefined for a text document", async () => {
    const viewer = await open({ bytes: new TextEncoder().encode("notes\n"), name: "notes.txt" });

    expect(await thumbnail(viewer)).toBeUndefined();
  });

  it("returns undefined for a PDF opened with a password", async () => {
    const viewer = await openWithPassword();
    encodings = [];

    expect(await thumbnail(viewer)).toBeUndefined();
    expect(jpegEncodings()).toEqual([]);
  });

  it("returns a thumbnail for an owner-password-only PDF (opens without a password)", async () => {
    const viewer = await open({ bytes: await buildOwnerEncryptedPdf(), name: "owner-only.pdf" });

    expect(await thumbnail(viewer)).toMatch(THUMB);
  });

  it("returns undefined rather than a data URL over 6 000 characters", async () => {
    const viewer = await open({ bytes: await makePdf(), name: "doc.pdf" });
    const huge = `data:image/jpeg;base64,${"A".repeat(7000)}`;
    canvasProto.toDataURL = () => huge;
    canvasProto.toBlob = function (callback: BlobCallback, type?: string) {
      setTimeout(() => callback(new Blob([new Uint8Array(6000)], { type: type ?? "image/png" })));
    };

    const thumb = await thumbnail(viewer);

    expect(thumb).toBeUndefined();
  });

  it("re-encodes once at quality 0.4 when the first thumbnail is over 6 000 characters", async () => {
    const viewer = await open({ bytes: await makePdf(), name: "doc.pdf" });
    const qualities: unknown[] = [];
    canvasProto.toBlob = function (callback: BlobCallback, type?: string, quality?: number) {
      qualities.push(quality);
      const size = Number(quality) > 0.5 ? 6000 : 1000;
      setTimeout(() => callback(new Blob([new Uint8Array(size)], { type: type ?? "image/png" })));
    };

    const thumb = await thumbnail(viewer);

    expect(qualities.filter((q) => q !== undefined)).toEqual([0.6, 0.4]);
    expect(thumb).toMatch(THUMB);
    expect(thumb!.length).toBeLessThanOrEqual(6000);
  });
});

describe("LC9 burn-in export", { timeout: 30000 }, () => {
  it("draws the stamp into the PDF, keeps the square embedded and lists the stamp in /NdvBurned", async () => {
    const viewer = await open({ bytes: await makePdf(), name: "doc.pdf" });
    addStampAndSquare(viewer);

    const out = await PDFDocument.load(await burnIn(viewer), { updateMetadata: false });

    const subtypes = annotDicts(out, 0).map(subtypeOf);
    expect(subtypes).not.toContain("Stamp");
    expect(subtypes).toContain("Square");
    expect(burnedIds(out)).toEqual(["stamp-1"]);
    expect(out.isEncrypted).toBe(false);
  });

  it("burns a signature like a stamp", async () => {
    const viewer = await open({ bytes: await makePdf(), name: "doc.pdf" });
    act(() =>
      viewer.store
        .getState()
        .commit((d) => addAnnotations(d, [inkStamp("signature-1", d.pages[0].id, true)])),
    );

    const out = await PDFDocument.load(await burnIn(viewer), { updateMetadata: false });

    expect(annotDicts(out, 0).map(subtypeOf)).not.toContain("Stamp");
    expect(burnedIds(out)).toEqual(["signature-1"]);
  });

  it("C3: keeps a stamp with replies as an annotation with its thread, burns the plain one", async () => {
    const viewer = await open({ bytes: await makePdf(), name: "doc.pdf" });
    addThreadedAndPlainStamp(viewer);

    const out = await PDFDocument.load(await burnIn(viewer), { updateMetadata: false });

    const annots = annotDicts(out, 0);
    const stamps = annots.filter((a) => subtypeOf(a) === "Stamp");
    expect(stamps.map(nmOf)).toEqual(["threaded"]);
    const replies = annots.filter((a) => a.has(PDFName.of("IRT")));
    expect(replies.map(nmOf)).toEqual(["reply-1"]);
    expect(out.context.lookup(replies[0].get(PDFName.of("IRT")))).toBe(stamps[0]);
    expect(burnedIds(out)).toEqual(["plain"]);
  });

  it("C3: an image draws only stamps without replies; the .xfdf keeps the threaded stamp and its reply", async () => {
    vi.mocked(createImageBitmap).mockResolvedValueOnce({
      width: 300,
      height: 200,
      close: () => undefined,
    } as unknown as ImageBitmap);
    const viewer = await open({ bytes: makePngBytes(), name: "scan.png" });
    addThreadedAndPlainStamp(viewer);
    const raster = vi.spyOn(rasterize, "rasterizePdf");

    await burnIn(viewer);

    const drawn = await PDFDocument.load(raster.mock.calls[0][0] as Uint8Array, {
      updateMetadata: false,
    });
    expect(annotDicts(drawn, 0)).toEqual([]);
    // One drawn appearance: the plain stamp's.
    const xobjects = drawn.getPage(0).node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict);
    expect(xobjects?.keys().filter((k) => k.decodeText().startsWith("FlatAnnot"))).toHaveLength(1);
    const xfdf = viewer.handle.exportXfdfWithoutStamps();
    expect(xfdf).toContain('name="threaded"');
    expect(xfdf).toContain("Approved?");
    expect(xfdf).not.toContain('name="plain"');
  });

  it("draws the stamp only once after a mid-session save (re-derived from the opened source)", async () => {
    const viewer = await open({ bytes: await makePdf(), name: "doc.pdf" });
    addStampAndSquare(viewer);
    const first = await PDFDocument.load(await burnIn(viewer), { updateMetadata: false });
    // Create version: the host stored `first`; the model still holds the stamp as an annotation.
    act(() => viewer.handle.markSaved());
    addSquare(viewer, "square-2");

    const second = await PDFDocument.load(await burnIn(viewer), { updateMetadata: false });

    expect(annotDicts(second, 0).map(subtypeOf)).not.toContain("Stamp");
    expect(contentLength(second)).toBe(contentLength(first));
    expect(burnedIds(second)).toEqual(["stamp-1"]);
  });

  it.each([
    [
      "PNG",
      () => ({ bytes: makePngBytes(), name: "scan.png" }),
      "image/png",
      [0x89, 0x50, 0x4e, 0x47],
    ],
    [
      "JPEG",
      () => ({ bytes: makeJpegBytes(), name: "photo.jpg" }),
      "image/jpeg",
      [0xff, 0xd8, 0xff],
    ],
  ])("returns a %s image of the same format and pixel size", async (_f, file, mime, magic) => {
    vi.mocked(createImageBitmap).mockResolvedValueOnce({
      width: 300,
      height: 200,
      close: () => undefined,
    } as unknown as ImageBitmap);
    const viewer = await open(file());
    expect(viewer.store.getState().mode).toBe("image");
    addStampAndSquare(viewer);
    encodings = [];

    const bytes = await burnIn(viewer);

    expect([...bytes.slice(0, magic.length)]).toEqual(magic);
    expect(encodings.filter((e) => e.type === mime)).toContainEqual(
      expect.objectContaining({ width: 300, height: 200 }),
    );
  });

  it("drops a stored .xfdf stamp whose id the PDF lists as burned, keeps the other annotations", async () => {
    const doc = await PDFDocument.load(await makePdf());
    doc.catalog.set(PDFName.of("NdvBurned"), doc.context.obj([PDFString.of("host-stamp")]));
    const bytes = await doc.save({ useObjectStreams: false });
    const xfdf = xfdfDocument(
      '<stamp page="0" rect="300,300,400,350" name="host-stamp" title="Stored" icon="Approved" />' +
        '<square page="0" rect="100,100,200,200" color="#FF0000" name="host-square" title="Stored" />',
    );

    const viewer = await open({ bytes, name: "doc.pdf" }, { xfdf });

    const ids = viewer.doc()!.annotations.map((a) => a.id);
    expect(ids).toContain("host-square");
    expect(ids).not.toContain("host-stamp");
  });

  it("imports the same .xfdf stamp when the PDF has no /NdvBurned (guard)", async () => {
    const xfdf = xfdfDocument(
      '<stamp page="0" rect="300,300,400,350" name="host-stamp" title="Stored" icon="Approved" />',
    );

    const viewer = await open({ bytes: await makePdf(), name: "doc.pdf" }, { xfdf });

    expect(viewer.doc()!.annotations.map((a) => a.id)).toContain("host-stamp");
  });

  it("does not offer to embed into an owner-password-only PDF with a stamp (guard: no rewrite)", async () => {
    const viewer = await open({ bytes: await buildOwnerEncryptedPdf(), name: "owner-only.pdf" });
    addStampAndSquare(viewer);

    expect(await viewer.handle.canEmbedAnnotations()).toBe(false);
  });

  it("refuses to burn stamps into a protected PDF at the export itself (security S1)", async () => {
    const viewer = await open({ bytes: await buildOwnerEncryptedPdf(), name: "owner-only.pdf" });
    addStampAndSquare(viewer);

    await expect(burnIn(viewer)).rejects.toThrow(/protected/i);
  });
});
