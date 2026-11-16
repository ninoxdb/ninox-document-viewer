// @vitest-environment node
// pdf.js runs with its fake worker in Node; jsdom would make it try a real Worker.
/**
 * spec AP2.6 and AP3.6: importing Acrobat-style callouts and carets from a PDF.
 * - A `/FreeText /IT /FreeTextCallout` with `/CL /LE /RD` becomes an editable free text with
 *   `callout`; `/IT /CL /LE /RD` are consumed into it, not passed through as `pdfExtras`, and `/CL`
 *   is reproducible (not foreign). A callout with detail the writer cannot draw stays foreign.
 * - A `/Caret` (`/Sy`, `/RD` consumed, not foreign) becomes a `caret` with comment and replies.
 * - A replace mark (`/IRT` + `/RT /Group`, either direction) collapses into ONE caret with
 *   `replaced`, whose `sourceId` is the `/IRT` parent and whose comment is the parent's. Both
 *   members count as imported. If either member is foreign, neither is imported.
 */
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import {
  buildCalloutPdf,
  buildInsertCaretPdf,
  buildReplacePdf,
  CALLOUT,
  CARET,
} from "../../../tests/fixtures/calloutCaretPdfs";
import { makePage } from "../../../tests/fixtures/factories";
import { importPageAnnotations, readAnnotationExtras } from "./importAnnotations";

const page = makePage({ id: "page-1", width: 600, height: 800 });

async function importPdf(bytes: Uint8Array) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    const items = await (await (await task.promise).getPage(1)).getAnnotations();
    const extras = await readAnnotationExtras(bytes);
    return { extras, result: importPageAnnotations(items, "page-1", page, extras) };
  } finally {
    await task.destroy();
  }
}

describe("callout import (AP2.6)", () => {
  it("imports an Acrobat-style callout as an editable free text with a callout", async () => {
    const { bytes, id } = await buildCalloutPdf();

    const { result, extras } = await importPdf(bytes);

    expect(result.annotations).toHaveLength(1);
    const [callout] = result.annotations;
    expect(callout).toMatchObject({
      type: "freetext",
      id: CALLOUT.nm,
      text: CALLOUT.text,
      sourceId: id,
    });
    expect((callout as { callout?: unknown }).callout).toBeTruthy();
    expect(extras.get(id)?.foreign).toBeFalsy();
  });

  it("falls back to /Rect when /RD is larger than the box (review r1)", async () => {
    const { bytes } = await buildCalloutPdf({ rd: [300, 0, 0, 0] });

    const { result } = await importPdf(bytes);

    expect(result.annotations[0].rect).toEqual([...CALLOUT.rect]);
  });

  it("consumes /IT, /CL, /LE and /RD into the callout instead of pdfExtras", async () => {
    const { bytes } = await buildCalloutPdf();

    const { result } = await importPdf(bytes);

    const extras = result.annotations[0].pdfExtras;
    expect(extras?.IT).toBeUndefined();
    expect(extras?.RD).toBeUndefined();
  });

  it("imports the 4-number /CL without a knee", async () => {
    const { bytes } = await buildCalloutPdf({ knee: false });

    const { result } = await importPdf(bytes);

    expect((result.annotations[0] as { callout?: unknown }).callout).toBeTruthy();
  });

  it("keeps a callout with detail the writer cannot draw foreign", async () => {
    const { bytes, id } = await buildCalloutPdf({ foreignDetail: true });

    const { extras } = await importPdf(bytes);

    expect(extras.get(id)?.foreign).toBe(true);
  });
});

describe("caret import (AP3.6)", () => {
  it("imports an insert caret with its comment and replies; /Sy and /RD are not foreign", async () => {
    const { bytes, id } = await buildInsertCaretPdf();

    const { result, extras } = await importPdf(bytes);

    expect(result.annotations).toHaveLength(1);
    expect(result.annotations[0]).toMatchObject({
      type: "caret",
      id: CARET.caretNm,
      contents: CARET.insertion,
      sourceId: id,
      replies: [{ id: "caret-reply", contents: "Agreed" }],
    });
    expect(result.annotations[0]).not.toHaveProperty("replaced");
    expect(result.annotations[0].pdfExtras?.RD).toBeUndefined();
    expect(result.importedIds).toContain(id);
    expect(extras.get(id)?.foreign).toBeFalsy();
  });

  it.each(["caret", "strikeout"] as const)(
    "collapses a replace mark whose %s is the /IRT parent into one editable caret",
    async (parent) => {
      const { bytes, caretId, strikeId } = await buildReplacePdf({ parent });

      const { result, extras } = await importPdf(bytes);

      expect(result.annotations).toHaveLength(1);
      const [caret] = result.annotations;
      expect(caret).toMatchObject({
        type: "caret",
        contents: CARET.replacement,
        sourceId: parent === "caret" ? caretId : strikeId,
      });
      const replaced = (caret as { replaced?: { quadPoints: number[] } }).replaced;
      expect(replaced?.quadPoints).toHaveLength(8);
      expect([...(replaced?.quadPoints ?? [])].sort((a, b) => a - b)).toEqual(
        [...CARET.quad].sort((a, b) => a - b),
      );
      expect(result.importedIds).toEqual(expect.arrayContaining([caretId, strikeId]));
      expect(extras.get(caretId)?.foreign).toBeFalsy();
      expect(extras.get(strikeId)?.foreign).toBeFalsy();
    },
  );

  it.each([
    ["caret", "caret"],
    ["caret", "strikeout"],
    ["strikeout", "caret"],
    ["strikeout", "strikeout"],
  ] as const)("with parent %s and a foreign %s imports neither member", async (parent, foreign) => {
    const { bytes, caretId, strikeId } = await buildReplacePdf({ parent, foreign });

    const { result } = await importPdf(bytes);

    expect(result.annotations).toEqual([]);
    expect(result.importedIds).not.toContain(caretId);
    expect(result.importedIds).not.toContain(strikeId);
  });
});
