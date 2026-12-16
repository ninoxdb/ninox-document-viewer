// @vitest-environment node
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { afterEach, describe, expect, it } from "vitest";
import { buildSourcePdf, TINY_PNG } from "../../../tests/fixtures/export/builders";
import { buildSignedPdf } from "../../../tests/fixtures/signedPdf";
import type { StampAnnotation } from "../model/types";
import { serializeXfdf } from "../xfdf/serializeXfdf";
import { applyXfdf, exportPdf, openDocument, signatures, type CoreDocument } from "./document";
import * as create from "./factories";
import * as mutations from "./mutations";

const opened: CoreDocument[] = [];
async function open(bytes: Uint8Array, options: Parameters<typeof openDocument>[1] = {}) {
  const doc = await openDocument(bytes, options);
  opened.push(doc);
  return doc;
}
afterEach(async () => {
  await Promise.all(opened.splice(0).map((d) => d.close()));
});

const who = { author: "Jane Doe", authorId: "u-1", now: "2026-12-16T09:00:00.000Z" };
const LINE = "Signed with Viewer | Jane Doe [u-1] | 2026-12-16 09:00 UTC";

/** A model with an ink and an image signature as the viewer saves them, applied as stored XFDF. */
async function signedByHand() {
  const bytes = await buildSourcePdf();
  const doc = await open(bytes);
  const pageId = doc.model.pages[1].id;
  const base = create.textStamp({ ...who, pageId, center: { x: 0, y: 0 }, label: "x" });
  const ink: StampAnnotation = {
    ...base,
    id: "sig-ink",
    rect: [100, 100, 260, 160],
    appearance: {
      kind: "ink",
      strokes: [
        [
          { x: 0, y: 0.5 },
          { x: 0.3, y: 0.1 },
          { x: 0.6, y: 0.9 },
          { x: 1, y: 0.4 },
        ],
      ],
      color: "#1D4ED8",
      strokeWidth: 2,
      aspectRatio: 160 / 60,
    },
    isSignature: true,
    signingLine: LINE,
  };
  const image: StampAnnotation = {
    ...base,
    id: "sig-image",
    rect: [300, 400, 380, 440],
    appearance: {
      kind: "image",
      dataUrl: `data:image/png;base64,${Buffer.from(TINY_PNG).toString("base64")}`,
    },
    isSignature: true,
  };
  const xfdf = serializeXfdf({ ...doc.model, annotations: [ink, image] });
  const model = applyXfdf(doc, doc.model, xfdf, { allowNewSignatures: true }).model;
  return { bytes, doc, model, xfdf };
}

describe("signatures (owner request O-01)", () => {
  it("reports no signature on an unsigned document", async () => {
    const doc = await open(await buildSourcePdf());
    const stamp = create.textStamp({
      ...who,
      pageId: doc.model.pages[0].id,
      center: { x: 100, y: 100 },
      label: "APPROVED",
    });
    const model = mutations.addAnnotations(doc.model, [stamp]);
    expect(await signatures(doc, model)).toEqual({ signed: false, digital: [], handwritten: [] });
  });

  it("reports signed digital signature fields, not verified", async () => {
    const doc = await open(await buildSignedPdf());
    const result = await signatures(doc, doc.model);
    expect(result.signed).toBe(true);
    expect(result.digital).toEqual(doc.signatureFields);
    expect(result.digital.some((s) => s.signed)).toBe(true);
    expect(result.handwritten).toEqual([]);
  });

  it("reports handwritten signatures with their signing line and an image of each", async () => {
    const { doc, model } = await signedByHand();
    const result = await signatures(doc, model);
    expect(result.signed).toBe(true);
    expect(result.handwritten).toMatchObject([
      {
        id: "sig-ink",
        pageIndex: 1,
        page: { id: model.pages[1].id },
        rect: [100, 100, 260, 160],
        author: "Jane Doe",
        authorId: "u-1",
        createdAt: who.now,
        appearance: "ink",
        signingLine: {
          raw: LINE,
          name: "Jane Doe",
          userId: "u-1",
          time: "2026-12-16T09:00:00.000Z",
        },
      },
      { id: "sig-image", appearance: "image", signingLine: null },
    ]);
    for (const signature of result.handwritten) {
      const image = signature.image!;
      expect(image.mimeType).toBe("image/png");
      const decoded = await loadImage(image.bytes);
      const [x1, y1, x2, y2] = signature.rect;
      expect(decoded.width / decoded.height).toBeCloseTo((x2 - x1) / (y2 - y1), 1);
      expect(Math.max(decoded.width, decoded.height)).toBe(600);
      // The signature is drawn: some pixels are not white.
      const canvas = createCanvas(decoded.width, decoded.height);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(decoded, 0, 0);
      const { data } = ctx.getImageData(0, 0, decoded.width, decoded.height);
      let ink = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] < 600) ink++;
      expect(ink).toBeGreaterThan(0);
    }
    const withoutImages = await signatures(doc, model, { images: false });
    expect(withoutImages.handwritten.map((s) => s.image)).toEqual([null, null]);
  });

  it("keeps an unknown signing line format raw", async () => {
    const { doc, model } = await signedByHand();
    const odd = model.annotations.map((a) =>
      a.id === "sig-image" ? { ...a, signingLine: "Signed by hand" } : a,
    );
    const [, image] = (await signatures(doc, { ...model, annotations: odd }, { images: false }))
      .handwritten;
    expect(image.signingLine).toEqual({
      raw: "Signed by hand",
      name: null,
      userId: null,
      time: null,
    });
  });

  it("refuses a closed document", async () => {
    const doc = await openDocument(await buildSourcePdf());
    await doc.close();
    await expect(signatures(doc, doc.model)).rejects.toMatchObject({ code: "CLOSED" });
  });

  it("finds a viewer-placed signature again after exportPdf and re-opening", async () => {
    const { doc, model } = await signedByHand();
    const { bytes } = await exportPdf(doc, model);
    const reopened = await open(bytes);
    const result = await signatures(reopened, reopened.model, { images: false });
    // Recorded outcome of the embed path (see README and ADR 0018).
    expect(result.handwritten.map((s) => s.id).sort()).toEqual(["sig-image", "sig-ink"]);
    expect(result.handwritten.find((s) => s.id === "sig-ink")?.signingLine?.raw).toBe(LINE);
  });
});
