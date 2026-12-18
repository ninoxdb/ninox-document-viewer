// @vitest-environment node
import { readFileSync } from "node:fs";
import { PDFDocument } from "@cantoo/pdf-lib";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildOutlinedPdf,
  buildSourcePdf,
  TINY_PNG,
} from "../../../tests/fixtures/export/builders";
import { buildLayeredPdf } from "../../../tests/fixtures/layeredPdf";
import { buildSignedPdf } from "../../../tests/fixtures/signedPdf";
import { HOST_SAMPLE_XFDF } from "../../../tests/fixtures/xfdf/hostSample";
import { buildAnnotatedPdf, buildFormPdf } from "../../../tests/fixtures/xfdf/syntheticPdf";
import { sourceProtection } from "../export/protect";
import { ImageDecodeError } from "../image/decodeError";
import { PdfPasswordError } from "../pdf/errors";
import { ThumbnailTooLargeError } from "../thumbnail/errors";
import { XfdfParseError } from "../xfdf/parseXfdf";
import { serializeXfdf } from "../xfdf/serializeXfdf";
import type { StampAnnotation } from "../model/types";
import {
  applyXfdf,
  attachFile,
  canEmbedAnnotations,
  CoreDocument,
  DEFAULT_MAX_MATCHES,
  exportImage,
  exportPdf,
  insertFile,
  openDocument,
  renderPage,
  toXfdf,
} from "./document";
import { diff } from "./diff";
import { CoreError } from "./errors";
import * as create from "./factories";
import * as mutations from "./mutations";

const author = { author: "Review agent", authorId: "agent-1", now: "2026-12-15T10:00:00.000Z" };
const opened: CoreDocument[] = [];

async function open(bytes: Uint8Array, options: Parameters<typeof openDocument>[1] = {}) {
  const doc = await openDocument(bytes, options);
  opened.push(doc);
  return doc;
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map((doc) => doc.close()));
});

async function pdfInfo(bytes: Uint8Array) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  const annotations = await (await doc.getPage(1)).getAnnotations();
  const pages = doc.numPages;
  await task.destroy();
  return { pages, annotations };
}

describe("openDocument", () => {
  it("opens a PDF with pages, text, search and quads", async () => {
    const doc = await open(await buildSourcePdf({ embeddedText: true }), { name: "two.pdf" });
    expect(doc.kind).toBe("pdf");
    expect(doc.model.name).toBe("two.pdf");
    expect(doc.model.pages).toHaveLength(2);
    expect(doc.firstSource.name).toBe("two.pdf");
    expect(doc.sources.size).toBe(1);
    expect((await doc.pageText(1)).text).toContain("Page 2");
    // Cached.
    expect(doc.pageText(1)).toBe(doc.pageText(doc.model.pages[1]));
    const { matches, truncated } = await doc.search("page 2");
    expect(truncated).toBe(false);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ pageIndex: 1, pageId: doc.model.pages[1].id });
    expect(matches[0].excerpt.hit).toBe("Page 2");
    expect(matches[0].quadPoints).toHaveLength(8);
    const [x1, y1, x2] = matches[0].quadPoints;
    expect(x1).toBeCloseTo(72, 0);
    expect(x2).toBeGreaterThan(x1);
    expect(y1).toBeGreaterThan(841.89 - 72);
    expect(
      (await doc.search("Page", { caseSensitive: true, wholeWord: true })).matches,
    ).toHaveLength(2);
    expect(await doc.textQuads(0, 0, 4)).toHaveLength(8);
    expect(await doc.textQuads(0, 100, 200)).toEqual([]);
    await expect(doc.pageText(5)).rejects.toMatchObject({ code: "PAGE_OUT_OF_RANGE" });
    expect(doc.warnings).toEqual([]);
    expect(doc.xfdf).toBeNull();
  });

  it("caps search results at maxMatches and says so (truncated)", async () => {
    const doc = await open(await buildSourcePdf({ embeddedText: true }));
    const all = await doc.search("page");
    expect(all).toMatchObject({ truncated: false });
    expect(all.matches).toHaveLength(2);
    // Exactly at the cap: everything, not truncated.
    expect(await doc.search("page", { maxMatches: 2 })).toMatchObject({ truncated: false });
    const capped = await doc.search("page", { maxMatches: 1 });
    expect(capped.truncated).toBe(true);
    expect(capped.matches).toEqual([all.matches[0]]);
    // Plain data, so an agent gets the flag over JSON.
    expect(JSON.parse(JSON.stringify(capped))).toEqual(capped);
    expect(await doc.search("absent term")).toEqual({ matches: [], truncated: false });
    for (const maxMatches of [0, -1, 1.5, Number.NaN])
      await expect(doc.search("page", { maxMatches })).rejects.toThrow(RangeError);
    expect(DEFAULT_MAX_MATCHES).toBe(10_000);
  });

  it("searches an image document with the same result shape (no text, no OCR)", async () => {
    const doc = await open(TINY_PNG, { name: "scan.png" });
    expect(await doc.search("page")).toEqual({ matches: [], truncated: false });
  });

  it("measures character boundaries on first use and keeps an assigned value", async () => {
    const doc = await open(await buildSourcePdf({ embeddedText: true }));
    const item = (await doc.pageText(0)).items.find((i) => i.length > 1)!;
    const measured = item.offsets!;
    expect(measured).toHaveLength(item.length + 1);
    expect(item.offsets).toBe(measured);
    const even = measured.map((_, i) => i / item.length);
    item.offsets = even;
    expect(item.offsets).toBe(even);
  });

  // Parity T3-02: boxes as the viewer's pdf.js text layer lays the text out, in the system font
  // behind the generic family. The e2e spec core-search-parity compares them with Chromium.
  it("places search quads as the viewer's text layer does (T3-02)", async () => {
    const doc = await open(new Uint8Array(readFileSync("samples/documents/text.pdf")));
    const { matches: hits } = await doc.search("Handbook", {
      caseSensitive: true,
      wholeWord: true,
    });
    // The title: one text item, 28 pt, baseline y = 566, starting at x = 64.
    const hit = hits.find((h) => h.quadPoints[1] > 566 + 14)!;
    const page = await doc.pageText(hit.pageIndex);
    const title = page.items.find((item) => item.length === 22)!;
    const ctx = createCanvas(1, 1).getContext("2d");
    ctx.font = "1000px sans-serif";
    const canvasWidth = ctx.measureText("Hiking Safety Handbook").width;
    const { fontBoundingBoxAscent: a, fontBoundingBoxDescent: d } = ctx.measureText("");
    ctx.fontKerning = "normal";
    const at = (prefix: string) => 64 + (title.width * ctx.measureText(prefix).width) / canvasWidth;
    const ascent = a / 1000;
    const descent = Math.abs(d) / 1000;
    const above = 28 * (ascent / (ascent + descent) + (ascent + descent - 1) / 2);
    const [x0, top, x1, , , bottom] = hit.quadPoints;
    expect(x0).toBeCloseTo(at("Hiking Safety "), 1);
    expect(x1).toBeCloseTo(at("Hiking Safety Handbook"), 1);
    expect(top).toBeCloseTo(566 + above, 1);
    expect(top - bottom).toBeCloseTo(28 * (ascent + descent), 1);
  });

  it("reads annotations, replies and the ids an XFDF export deletes", async () => {
    const { bytes } = await buildAnnotatedPdf();
    const doc = await open(bytes, { name: "a.pdf" });
    expect(doc.model.annotations.length).toBeGreaterThan(5);
    expect(doc.sourcedIds.size).toBe(doc.model.annotations.filter((a) => a.sourceId).length);
    const [first] = doc.model.annotations;
    const model = mutations.deleteAnnotations(doc.model, [first.id]);
    const xfdf = toXfdf(doc, model);
    expect(xfdf).toContain(`<delete><id>${first.id}</id></delete>`);
    const back = applyXfdf(doc, doc.model, xfdf);
    expect(back.model.annotations.map((a) => a.id)).not.toContain(first.id);
    expect(back.deletedIds).toEqual([first.id]);
    // R1-02: an XFDF round trip with replies changes key order only, which diff ignores.
    const replied = mutations.addReply(
      model,
      model.annotations[0].id,
      create.reply({ ...author, contents: "Agreed" }),
    );
    const reloaded = applyXfdf(doc, doc.model, toXfdf(doc, replied)).model;
    expect(diff(replied, reloaded).empty).toBe(true);
  });

  it("reads form fields and values and fills them", async () => {
    const { bytes } = await buildFormPdf();
    const doc = await open(bytes, { name: "form.pdf" });
    expect(doc.model.formValues["person.name"]).toBe("Jane Example");
    expect(doc.model.fields.map((f) => f.type)).toEqual(
      expect.arrayContaining(["text", "checkbox", "radio", "combobox", "listbox", "signature"]),
    );
    let model = mutations.setFormValue(doc.model, "person.name", "Max Example");
    model = mutations.setFormValue(model, "optOut", true);
    model = mutations.setFormValue(model, "choice", "A");
    model = mutations.setFormValue(model, "languages", ["de"]);
    const { bytes: pdf } = await exportPdf(doc, model);
    const again = await open(pdf);
    expect(again.model.formValues).toMatchObject({
      "person.name": "Max Example",
      optOut: true,
      choice: "A",
      languages: ["de"],
    });
    expect(doc.signatureFields.map((s) => s.fieldName)).toContain("signature");
  });

  it("asks for the password of an encrypted PDF", async () => {
    const { bytes } = await buildFormPdf("fixture-only-password");
    await expect(openDocument(bytes)).rejects.toBeInstanceOf(PdfPasswordError);
    await expect(openDocument(bytes, { password: "wrong" })).rejects.toMatchObject({
      incorrect: true,
    });
    const doc = await open(bytes, { password: "fixture-only-password" });
    expect(doc.firstSource.encrypted).toBe(true);
    expect(await canEmbedAnnotations(doc, doc.model)).toBe(false);
    // The page renders from the decrypted copy.
    const page = await renderPage(doc, doc.model, 0, { maxSize: 100 });
    expect(page.mimeType).toBe("image/jpeg");
    // Decrypting, exporting and rendering: slow under coverage on small machines.
  }, 20_000);

  // Parity T3-01: saved as the viewer's export dialog saves it, with the source's protection.
  it("keeps the protection of an encrypted PDF when exporting and flattening", async () => {
    const password = "fixture-only-password";
    const { bytes } = await buildFormPdf(password);
    const doc = await open(bytes, { password });
    const pageId = doc.model.pages[0].id;
    const stamp = create.textStamp({ ...author, pageId, center: { x: 300, y: 400 }, label: "OK" });
    const model = mutations.addAnnotations(doc.model, [stamp]);

    for (const annotations of ["embed", "flatten", "burnStamps"] as const) {
      const out = await exportPdf(doc, model, { annotations });
      await expect(openDocument(out.bytes)).rejects.toBeInstanceOf(PdfPasswordError);
      await expect(PDFDocument.load(out.bytes, { password })).resolves.toBeDefined();
      const reopened = await open(out.bytes, { password });
      expect(reopened.firstSource.encrypted, annotations).toBe(true);
      expect(reopened.warnings, annotations).toEqual([]);
      expect(reopened.model.pages).toHaveLength(1);
      expect(reopened.model.formValues["person.name"]).toBe("Jane Example");
      const stamps = reopened.model.annotations.filter((a) => a.type === "stamp");
      expect(
        stamps.map((a) => a.id),
        annotations,
      ).toEqual(annotations === "embed" ? [stamp.id] : []);
    }
  }, 60_000);

  // R10-02: an agent is never told it set a protection it did not get.
  it("refuses a different protection for an encrypted PDF (PROTECTION_LOCKED)", async () => {
    const password = "fixture-only-password";
    const { bytes } = await buildFormPdf(password);
    const doc = await open(bytes, { password });
    const kept = sourceProtection(doc.firstSource);
    for (const protection of [
      { ...kept, userPassword: "another-fixture-password" },
      { ...kept, ownerPassword: "owner-fixture-password" },
      { ...kept, permissions: { ...kept.permissions, copying: !kept.permissions.copying } },
    ]) {
      await expect(exportPdf(doc, doc.model, { protection })).rejects.toMatchObject({
        code: "PROTECTION_LOCKED",
      });
    }
    // The same protection, or none, exports as before.
    for (const protection of [kept, null, undefined]) {
      const out = await exportPdf(doc, doc.model, { protection });
      await expect(PDFDocument.load(out.bytes, { password })).resolves.toBeDefined();
    }
    // Unencrypted documents take any protection.
    const plain = await open(await buildSourcePdf());
    const protectedOut = await exportPdf(plain, plain.model, {
      protection: { ...kept, userPassword: "another-fixture-password" },
    });
    await expect(openDocument(protectedOut.bytes)).rejects.toBeInstanceOf(PdfPasswordError);
  }, 60_000);

  it("reads the outline, attachments and layers", async () => {
    const outlined = await open(await buildOutlinedPdf());
    expect(outlined.outline.length).toBeGreaterThan(0);
    const layered = await buildLayeredPdf({
      layers: [
        { name: "Walls", color: [1, 0, 0], rect: [10, 10, 50, 50] },
        { name: "Notes", color: [0, 0, 1], rect: [60, 10, 50, 50] },
      ],
    });
    const doc = await open(layered.bytes, { name: "plan.pdf" });
    expect(doc.layers).toHaveLength(1);
    expect(doc.layers[0].groups.map((g) => g.name)).toEqual(["Walls", "Notes"]);
    const hidden = mutations.setLayerVisibility(doc.model, doc.layers[0].sourceKey, {
      [layered.ids[0]]: false,
    });
    const { bytes } = await exportPdf(doc, hidden, { layers: "model" });
    expect(bytes.byteLength).toBeGreaterThan(0);
    const attached = attachFile(doc, doc.model, {
      name: "notes.txt",
      bytes: new TextEncoder().encode("hello"),
      now: new Date("2026-12-15T10:00:00Z"),
    });
    expect(attached.attachments[0]).toMatchObject({
      name: "notes.txt",
      mimeType: "application/octet-stream",
      relationship: "Supplement",
      createdAt: "2026-12-15T10:00:00.000Z",
    });
    const reopened = await open((await exportPdf(doc, attached)).bytes);
    expect(reopened.attachments.map((a) => a.name)).toEqual(["notes.txt"]);
    expect(new TextDecoder().decode(reopened.attachments[0].bytes)).toBe("hello");
    const typed = attachFile(doc, doc.model, {
      name: "data.json",
      bytes: new Uint8Array(1),
      mimeType: "application/json",
      description: "d",
      relationship: "Data",
      now: "2026-01-01T00:00:00.000Z",
    });
    expect(typed.attachments[0]).toMatchObject({
      mimeType: "application/json",
      relationship: "Data",
    });
    expect(
      attachFile(doc, doc.model, { name: "x", bytes: new Uint8Array(1) }).attachments[0].createdAt,
    ).toMatch(/^\d{4}-/);
  });

  it("reports signed PDFs as not embeddable", async () => {
    const doc = await open(await buildSignedPdf());
    expect(doc.signatureFields.some((s) => s.signed)).toBe(true);
    expect(await canEmbedAnnotations(doc, doc.model)).toBe(false);
  });

  it("refuses new signatures in XFDF unless the host opts in for stored data (R2-01)", async () => {
    const bytes = await buildSourcePdf();
    const doc = await open(bytes);
    const pageId = doc.model.pages[0].id;
    const stamp = create.textStamp({ ...author, pageId, center: { x: 200, y: 300 }, label: "OK" });
    const signature: StampAnnotation = {
      ...stamp,
      id: "agent-signature",
      isSignature: true,
      signingLine: "Signed with Viewer | Jane Doe [u-1] | 2026-12-16 09:00 UTC",
    };
    const agentXfdf = serializeXfdf({ ...doc.model, annotations: [signature] });
    const refused = { code: "SIGNATURE_NOT_ALLOWED" };
    expect(() => applyXfdf(doc, doc.model, agentXfdf)).toThrow(expect.objectContaining(refused));
    // A signing line alone on a new stamp, or added to an existing stamp, is refused too.
    const lined = { ...stamp, signingLine: "Signed" };
    const withStamp = mutations.addAnnotations(doc.model, [stamp]);
    for (const model of [doc.model, withStamp])
      expect(() =>
        applyXfdf(doc, model, serializeXfdf({ ...doc.model, annotations: [lined] })),
      ).toThrow(expect.objectContaining(refused));

    // The host's own stored data: accepted with the opt-in, and on open.
    const stored = applyXfdf(doc, doc.model, agentXfdf, { allowNewSignatures: true }).model;
    const [placed] = stored.annotations as StampAnnotation[];
    expect(placed).toMatchObject({ id: "agent-signature", isSignature: true });
    expect(placed.signingLine).toBe(signature.signingLine);
    const reopened = await open(bytes, { xfdf: agentXfdf });
    expect(reopened.model.annotations).toMatchObject([{ isSignature: true }]);

    // Re-applying XFDF with the signatures the model has works without the opt-in.
    const again = applyXfdf(doc, stored, toXfdf(doc, stored)).model;
    expect(diff(stored, again).empty).toBe(true);
  });

  it("refuses removing an existing signature's flag or line through XFDF without the opt-in (R3-01)", async () => {
    const doc = await open(await buildSourcePdf());
    const pageId = doc.model.pages[0].id;
    const stamp = create.textStamp({ ...author, pageId, center: { x: 200, y: 300 }, label: "OK" });
    const signature: StampAnnotation = {
      ...stamp,
      id: "user-signature",
      isSignature: true,
      signingLine: "Signed with Viewer | Jane Doe [u-1] | 2026-12-16 09:00 UTC",
    };
    const model = applyXfdf(
      doc,
      doc.model,
      serializeXfdf({ ...doc.model, annotations: [signature] }),
      { allowNewSignatures: true },
    ).model;
    const resend = (a: StampAnnotation) => serializeXfdf({ ...model, annotations: [a] });
    const unflagged = resend({ ...signature, isSignature: false, signingLine: undefined });
    const unlined = resend({ ...signature, signingLine: undefined });
    for (const xml of [unflagged, unlined]) {
      expect(() => applyXfdf(doc, model, xml)).toThrow(
        expect.objectContaining({ code: "SIGNATURE_NOT_ALLOWED" }),
      );
      // The host's own stored data may do it.
      const allowed = applyXfdf(doc, model, xml, { allowNewSignatures: true }).model;
      expect((allowed.annotations[0] as StampAnnotation).signingLine).toBeUndefined();
    }
    expect(model.annotations).toMatchObject([{ isSignature: true }]);
    // Deleting it stays allowed.
    const remove = `<xfdf xmlns="http://ns.adobe.com/xfdf/"><annots/><delete><id>user-signature</id></delete></xfdf>`;
    const deleted = applyXfdf(doc, model, remove).model;
    expect(deleted.annotations).toEqual([]);
  });

  it("applies stored XFDF on open", async () => {
    const doc = await open(await buildSourcePdf(), { xfdf: HOST_SAMPLE_XFDF });
    expect(doc.model.annotations.length).toBeGreaterThan(0);
    expect(doc.xfdf).toMatchObject({ deletedIds: [] });
    expect(typeof doc.xfdf!.exact).toBe("boolean");
    const blank = await open(await buildSourcePdf(), { xfdf: "  " });
    expect(blank.xfdf).toBeNull();
    await expect(openDocument(await buildSourcePdf(), { xfdf: "<xfdf>" })).rejects.toBeInstanceOf(
      XfdfParseError,
    );
    // R1-01: deep nesting is a typed parse error, not a stack overflow.
    const deep = `<xfdf>${"<a>".repeat(200_000)}${"</a>".repeat(200_000)}</xfdf>`;
    expect(() => applyXfdf(doc, doc.model, deep)).toThrow(XfdfParseError);
  });

  it("opens images and exports them with stamps burned in", async () => {
    const doc = await open(TINY_PNG, { name: "scan.png" });
    expect(doc.kind).toBe("image");
    expect(doc.model.pages).toHaveLength(1);
    expect((await doc.pageText(0)).text).toBe("");
    expect(await canEmbedAnnotations(doc, doc.model)).toBe(false);
    const pageId = doc.model.pages[0].id;
    const model = mutations.addAnnotations(doc.model, [
      create.mark({ ...author, pageId, kind: "check", center: { x: 1, y: 1 } }),
    ]);
    const png = await exportImage(doc, model);
    expect(png.mimeType).toBe("image/png");
    expect([png.width, png.height]).toEqual([doc.model.pages[0].width, doc.model.pages[0].height]);
    const jpeg = await exportImage(doc, { ...model, name: "scan.jpg" }, { annotations: "flatten" });
    expect(jpeg.mimeType).toBe("image/jpeg");
    const pdf = await open(await buildSourcePdf());
    await expect(exportImage(pdf, pdf.model)).rejects.toMatchObject({ code: "WRONG_KIND" });
  });

  it("refuses files it cannot open", async () => {
    await expect(openDocument(new TextEncoder().encode("hello"))).rejects.toMatchObject({
      code: "UNSUPPORTED_FILE",
    });
    // R1-07: a damaged PDF passes pdf.js' InvalidPDFException through (documented).
    const pdf = await buildSourcePdf();
    await expect(openDocument(pdf.subarray(0, 40))).rejects.toMatchObject({
      name: "InvalidPDFException",
    });
    const heic = new Uint8Array([
      0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0x6d, 0x69, 0x66,
      0x31, 0x68, 0x65, 0x69, 0x63,
    ]);
    await expect(openDocument(heic)).rejects.toBeInstanceOf(ImageDecodeError);
    await expect(openDocument(TINY_PNG, { maxPixels: 0 })).rejects.toBeInstanceOf(
      ThumbnailTooLargeError,
    );
  });
});

describe("annotating and exporting", () => {
  it("creates every factory's annotation and embeds them into the PDF", async () => {
    const doc = await open(await buildSourcePdf({ embeddedText: true }), { name: "a.pdf" });
    const pageId = doc.model.pages[0].id;
    const at = { x: 100, y: 500 };
    const {
      matches: [hit],
    } = await doc.search("Page 1");
    const annotations = [
      create.textMarkup({
        ...author,
        pageId,
        type: "highlight",
        quadPoints: hit.quadPoints,
        text: "Page 1",
      }),
      create.textMarkup({ ...author, pageId, type: "underline", quadPoints: hit.quadPoints }),
      create.ink({ ...author, pageId, strokes: [[at, { x: 120, y: 520 }]], pen: "marker" }),
      create.ink({ ...author, pageId, strokes: [[at, { x: 130, y: 520 }]] }),
      create.line({ ...author, pageId, start: at, end: { x: 200, y: 500 } }),
      create.line({ ...author, pageId, start: at, end: { x: 200, y: 450 }, arrow: true }),
      create.shape({
        ...author,
        pageId,
        type: "square",
        rect: [100, 100, 200, 150],
        style: { fillColor: "#00FF00" },
      }),
      create.shape({ ...author, pageId, type: "circle", rect: [100, 200, 200, 250] }),
      create.poly({
        ...author,
        pageId,
        type: "polygon",
        vertices: [at, { x: 150, y: 550 }, { x: 200, y: 500 }],
      }),
      create.poly({ ...author, pageId, type: "polyline", vertices: [at, { x: 150, y: 450 }] }),
      create.freeText({ ...author, pageId, rect: [300, 300, 450, 330], text: "Checked" }),
      create.callout({ ...author, pageId, tip: at, text: "See here" }),
      create.callout({ ...author, pageId, tip: at, at: { x: 50, y: 400 } }),
      create.caret({ ...author, pageId, x: 120, bottom: 700, top: 712, contents: "insert" }),
      create.caret({ ...author, pageId, x: 120, bottom: 690, top: 702, replaced: hit.quadPoints }),
      create.note({ ...author, pageId, at, contents: "Please check @Jane Doe" }),
      create.note({ ...author, pageId, at, contents: "Help", icon: "Help" }),
      create.textStamp({ ...author, pageId, center: { x: 300, y: 600 }, label: "APPROVED" }),
      create.textStamp({
        ...author,
        pageId,
        center: { x: 300, y: 650 },
        label: "DRAFT",
        subLabel: "Agent, 15.12.2026",
        color: "#1D4ED8",
        contents: "c",
      }),
      create.imageStamp({
        ...author,
        pageId,
        center: at,
        dataUrl: `data:image/png;base64,${Buffer.from(TINY_PNG).toString("base64")}`,
        width: 20,
        height: 20,
      }),
      create.mark({ ...author, pageId, kind: "cross", center: at }),
      create.date({ ...author, pageId, at: { x: 400, y: 100 } }),
      create.date({
        ...author,
        pageId,
        at: { x: 400, y: 150 },
        text: "2026-12-15",
        locale: "de-DE",
      }),
    ];
    for (const a of annotations) {
      expect(a).toMatchObject({ author: "Review agent", authorId: "agent-1", pageId });
      if (a.type === "stamp") expect(a.isSignature).toBe(false);
    }
    expect(annotations[21]).toMatchObject({ text: "12/15/2026" });
    let model = mutations.addAnnotations(doc.model, annotations);
    const note = annotations[15];
    model = mutations.addReply(model, note.id, create.reply({ ...author, contents: "Done" }));
    const square = annotations[6];
    model = mutations.setStatus(model, square.id, "completed", author.now);
    const { bytes } = await exportPdf(doc, model);
    const reopened = await open(bytes);
    expect(reopened.model.annotations).toHaveLength(annotations.length);
    const thread = reopened.model.annotations.find((a) => a.id === note.id)!;
    expect(thread.replies.map((r) => r.contents)).toEqual(["Done"]);
    expect(await canEmbedAnnotations(doc, model)).toBe(true);
    // The XFDF of the same state reads back the same.
    const xfdf = toXfdf(doc, model);
    const back = applyXfdf(doc, doc.model, xfdf);
    expect(back.warnings).toEqual([]);
    expect(back.exact).toBe(true);
    expect(back.model.annotations).toEqual(model.annotations);
    expect(back.model.annotations.find((a) => a.id === square.id)!.status).toBe("completed");
    expect(toXfdf(doc, model, { withoutStamps: true })).not.toContain("<stamp");
  });

  it("flattens, burns stamps, excludes and protects", async () => {
    const doc = await open(await buildSourcePdf(), { name: "a.pdf" });
    const pageId = doc.model.pages[0].id;
    const model = mutations.addAnnotations(doc.model, [
      create.textStamp({ ...author, pageId, center: { x: 300, y: 600 }, label: "OK" }),
      create.note({ ...author, pageId, at: { x: 10, y: 800 }, contents: "n" }),
    ]);
    expect(
      (await pdfInfo((await exportPdf(doc, model, { annotations: "flatten" })).bytes)).annotations,
    ).toHaveLength(0);
    const burned = await pdfInfo(
      (await exportPdf(doc, model, { annotations: "burnStamps" })).bytes,
    );
    expect(burned.annotations.map((a) => a.subtype)).toEqual(["Text"]);
    const excluded = await exportPdf(doc, model, {
      annotations: "exclude",
      pages: [1],
      version: "PDF/A-2b",
      title: "T",
      author: "A",
      flattenForms: true,
      strict: false,
    });
    const info = await pdfInfo(excluded.bytes);
    expect(info).toMatchObject({ pages: 1, annotations: [] });
    const permissions = {
      printing: "highResolution" as const,
      copying: false,
      modifying: false,
      annotating: true,
      fillingForms: true,
      contentAccessibility: true,
      documentAssembly: false,
    };
    const protectedPdf = await exportPdf(doc, model, {
      protection: { userPassword: "", ownerPassword: "", permissions },
    });
    const reopened = await open(protectedPdf.bytes);
    expect(reopened.firstSource.encrypted).toBe(true);
  });

  it("rejects a strict export with warnings", async () => {
    const doc = await open(await buildSourcePdf({ standardFontText: true }));
    await expect(exportPdf(doc, doc.model, { version: "PDF/A-2b" })).rejects.toMatchObject({
      code: "EXPORT_WARNINGS",
    });
    const loose = await exportPdf(doc, doc.model, { version: "PDF/A-2b", strict: false });
    expect(loose.warnings.length).toBeGreaterThan(0);
  });

  it("renders any page with its annotations", async () => {
    const doc = await open(await buildSourcePdf(), { name: "a.pdf" });
    const pageId = doc.model.pages[1].id;
    const plain = await renderPage(doc, doc.model, 1, { maxSize: 200, format: "png" });
    const model = mutations.addAnnotations(doc.model, [
      create.shape({
        ...author,
        pageId,
        type: "square",
        rect: [200, 300, 400, 600],
        style: { fillColor: "#FF0000", color: "#FF0000" },
      }),
    ]);
    const drawn = await renderPage(doc, model, 1, { maxSize: 200, format: "png" });
    expect(plain.mimeType).toBe("image/png");
    expect(Math.max(drawn.width, drawn.height)).toBe(200);
    expect(drawn.bytes).not.toEqual(plain.bytes);
    expect(drawn.warnings).toEqual([]);
    const jpeg = await renderPage(doc, model, 0);
    expect(Math.max(jpeg.width, jpeg.height)).toBe(1600);
    await expect(renderPage(doc, model, 2)).rejects.toMatchObject({ code: "PAGE_OUT_OF_RANGE" });
    await expect(renderPage(doc, model, 0.5)).rejects.toBeInstanceOf(CoreError);
  });

  it("gives an inserted PDF new ids where they collide with the document's", async () => {
    const annotated = (await buildAnnotatedPdf()).bytes;
    const doc = await open(annotated, { name: "a.pdf" });
    expect(doc.model.annotations.length).toBeGreaterThan(0);
    const model = await insertFile(doc, doc.model, annotated, 0, { name: "a-again.pdf" });
    const ids = model.annotations.map((a) => a.id);
    expect(ids).toHaveLength(doc.model.annotations.length * 2);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("inserts PDFs, images and blank pages", async () => {
    const doc = await open(await buildSourcePdf(), { name: "a.pdf" });
    let model = await insertFile(doc, doc.model, (await buildAnnotatedPdf()).bytes, 1, {
      name: "b.pdf",
    });
    expect(model.pages).toHaveLength(3);
    model = await insertFile(doc, model, TINY_PNG, 0);
    model = mutations.insertPages(model, 4, {
      pages: [create.blankPage({ width: 100, height: 200 })],
      annotations: [],
      fields: [],
      formValues: {},
    });
    model = mutations.insertPages(model, 5, {
      pages: [create.blankPage()],
      annotations: [],
      fields: [],
      formValues: {},
    });
    expect(model.pages.map((p) => p.source.kind)).toEqual([
      "image",
      "pdf",
      "pdf",
      "pdf",
      "blank",
      "blank",
    ]);
    expect((await doc.pageText(4, model)).text).toBe("");
    const { bytes } = await exportPdf(doc, model, { strict: false });
    expect((await pdfInfo(bytes)).pages).toBe(6);
    expect(await canEmbedAnnotations(doc, model)).toBe(false);
    await expect(insertFile(doc, model, new Uint8Array(3), 0)).rejects.toMatchObject({
      code: "UNSUPPORTED_FILE",
    });
  });

  it("refuses work on a closed document", async () => {
    const doc = await openDocument(await buildSourcePdf());
    await doc.close();
    await doc.close();
    expect(doc.closed).toBe(true);
    await expect(doc.pageText(0)).rejects.toMatchObject({ code: "CLOSED" });
    await expect(renderPage(doc, doc.model, 0)).rejects.toMatchObject({ code: "CLOSED" });
    expect(() => attachFile(doc, doc.model, { name: "x", bytes: new Uint8Array(1) })).toThrow(
      CoreError,
    );
  });

  it("opens the demo samples", async () => {
    const annotated = await open(new Uint8Array(readFileSync("samples/documents/annotated.pdf")));
    expect(annotated.model.annotations.length).toBeGreaterThan(0);
  });
});
