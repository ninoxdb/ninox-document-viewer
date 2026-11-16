// @vitest-environment node
// pdf.js and the free text fonts need Node; the XFDF fixtures are parsed with jsdom's DOMParser.
/**
 * spec AP2.6 and AP2.7: a callout survives the embedded-PDF round trip (import →
 * buildPdf → import) with tip, knee, box, text and style, writes `/IT` and `/RD` once (consumed
 * on import, not passed through as `pdfExtras`), and comes back not foreign. Flatten draws it like
 * other annotations; the LC9 burn-in leaves it alone (it is not a stamp).
 */
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { JSDOM } from "jsdom";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import {
  buildCalloutPdf,
  buildReplacePdf,
  CALLOUT_XFDF,
} from "../../../tests/fixtures/calloutCaretPdfs";
import { buildSourcePdf, pdfPage } from "../../../tests/fixtures/export/builders";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import { makeExportOptions, makeModel, makeSource } from "../../../tests/fixtures/factories";
import type { Annotation, AnnotationOutput } from "../model/types";
import { importPageAnnotations, readAnnotationExtras } from "../pdf/importAnnotations";
import { parseXfdf } from "../xfdf/parseXfdf";
import { buildPdf } from "./buildPdf";

globalThis.DOMParser ??= new JSDOM().window.DOMParser;

const page = pdfPage("page-1", "main", 0, { width: 600, height: 800 });

async function importPdf(bytes: Uint8Array) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    const items = await (await (await task.promise).getPage(1)).getAnnotations();
    const extras = await readAnnotationExtras(bytes);
    return { extras, ...importPageAnnotations(items, page.id, page, extras) };
  } finally {
    await task.destroy();
  }
}

async function embed(
  bytes: Uint8Array,
  annotations: Annotation[],
  importedIds: string[] = [],
  mode: AnnotationOutput = "include",
) {
  const model = makeModel({ pages: [page], annotations });
  const source = makeSource(bytes, { importedIds, stableIds: true });
  const result = await buildPdf(
    model,
    new Map([[source.key, source]]),
    makeExportOptions({ annotations: mode }),
    nodeFontProvider(),
  );
  return result.bytes;
}

/** What must survive a round trip, without ids, sources and dates. */
function essence(a: Annotation | undefined): Record<string, unknown> {
  if (!a) return {};
  const dropped = new Set(["id", "sourceId", "pageId", "modifiedAt", "createdAt", "pdfExtras"]);
  return Object.fromEntries(Object.entries(a).filter(([key]) => !dropped.has(key)));
}

const freeTexts = async (bytes: Uint8Array) =>
  annotDicts(await PDFDocument.load(bytes), 0).filter((d) => subtypeOf(d) === "FreeText");

describe("callout embed round trip (AP2.6)", { timeout: 60000 }, () => {
  it("keeps an imported Acrobat-style callout, written once with /IT /FreeTextCallout, not foreign", async () => {
    const { bytes } = await buildCalloutPdf();
    const first = await importPdf(bytes);
    expect(first.annotations[0]).toHaveProperty("callout");

    const out = await embed(bytes, first.annotations, first.importedIds);

    const dicts = await freeTexts(out);
    expect(dicts).toHaveLength(1);
    expect(dicts[0].lookupMaybe(PDFName.of("IT"), PDFName)?.decodeText()).toBe("FreeTextCallout");
    const second = await importPdf(out);
    expect(second.annotations.map(essence)).toEqual(first.annotations.map(essence));
    expect(second.annotations[0].pdfExtras?.IT).toBeUndefined();
    expect(second.extras.get(second.annotations[0].sourceId!)?.foreign).toBeFalsy();
  });

  it("keeps a viewer-made callout (tip, knee, box, text, style), not foreign", async () => {
    const [callout] = parseXfdf(CALLOUT_XFDF, [page]).annotations;
    expect(callout).toHaveProperty("callout");

    const out = await embed(await buildSourcePdf({ sizes: [[600, 800]] }), [callout]);

    const { annotations, extras } = await importPdf(out);
    expect(annotations.map(essence)).toEqual([essence(callout)]);
    expect(extras.get(annotations[0].sourceId!)?.foreign).toBeFalsy();
  });
});

describe("callout flatten and burn-in (AP2.7)", { timeout: 60000 }, () => {
  it("flatten draws the callout into the page and removes the annotation (guard)", async () => {
    const [callout] = parseXfdf(CALLOUT_XFDF, [page]).annotations;

    const out = await embed(
      await buildSourcePdf({ sizes: [[600, 800]] }),
      [callout],
      [],
      "flatten",
    );

    expect(await freeTexts(out)).toHaveLength(0);
  });

  it("the LC9 burn-in leaves the callout an annotation", async () => {
    const [callout] = parseXfdf(CALLOUT_XFDF, [page]).annotations;

    const out = await embed(
      await buildSourcePdf({ sizes: [[600, 800]] }),
      [callout],
      [],
      "burnStamps",
    );

    const dicts = await freeTexts(out);
    expect(dicts).toHaveLength(1);
    expect(dicts[0].has(PDFName.of("CL"))).toBe(true);
  });
});

describe("older viewers (spec Compatibility)", { timeout: 60000 }, () => {
  it.each(["caret", "strikeout"] as const)(
    "an export that did not import the replace pair (parent %s) keeps both members untouched",
    async (parent) => {
      // An older viewer has no caret model: nothing of the pair is imported, so nothing is stripped.
      const { bytes } = await buildReplacePdf({ parent });

      const out = await embed(bytes, [], []);

      const types = annotDicts(await PDFDocument.load(out), 0).map(subtypeOf);
      expect(types.filter((t) => t === "Caret")).toHaveLength(1);
      expect(types.filter((t) => t === "StrikeOut")).toHaveLength(1);
    },
  );
});
