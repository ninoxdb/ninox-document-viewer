// @vitest-environment node
import { PDFDict, PDFDocument, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import {
  buildAnnotatedPdf,
  buildOutlinedPdf,
  pdfPage,
} from "../../../tests/fixtures/export/builders";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import { openWithPdfjs } from "../../../tests/fixtures/export/pdfjs";
import type { OutputPage } from "./assemble";
import { addBookmarks, pruneDestinations } from "./outline";

type Item = { title: string; items: Item[] };

async function outlineTitles(doc: PDFDocument): Promise<Item[]> {
  const pdf = await openWithPdfjs(await doc.save());
  const simplify = (items: { title: string; items: unknown[] }[]): Item[] =>
    items.map((i) => ({ title: i.title, items: simplify(i.items as never) }));
  return simplify(((await pdf.getOutline()) ?? []) as never);
}

function outputs(doc: PDFDocument, indices: number[]): OutputPage[] {
  return indices.map((i) => ({ model: pdfPage(`p${i}`, "main", i), page: doc.getPage(i) }));
}

function count(doc: PDFDocument, title?: string): number | undefined {
  const root = doc.catalog.lookup(PDFName.of("Outlines"), PDFDict);
  if (!title) return root.lookup(PDFName.of("Count"), PDFNumber).asNumber();
  let item = root.lookupMaybe(PDFName.of("First"), PDFDict);
  while (item && item.lookup(PDFName.of("Title"))?.toString() !== `(${title})`) {
    item = item.lookupMaybe(PDFName.of("Next"), PDFDict);
  }
  return item?.lookupMaybe(PDFName.of("Count"), PDFNumber)?.asNumber();
}

describe("pruneDestinations", () => {
  it("keeps everything when all pages are exported", async () => {
    const doc = await PDFDocument.load(await buildOutlinedPdf());
    pruneDestinations(doc, outputs(doc, [0, 1, 2]));
    expect((await outlineTitles(doc)).map((i) => i.title)).toEqual([
      "One",
      "Two",
      "Three",
      "Closed",
    ]);
    expect(count(doc)).toBe(5);
  });

  it("removes items pointing at dropped pages and recounts", async () => {
    const doc = await PDFDocument.load(await buildOutlinedPdf());
    pruneDestinations(doc, outputs(doc, [0]));
    expect(await outlineTitles(doc)).toEqual([
      { title: "One", items: [] },
      { title: "Closed", items: [] },
    ]);
    expect(count(doc)).toBe(2);
    expect(count(doc, "One")).toBeUndefined();
  });

  it("keeps parents of surviving children but drops their destination", async () => {
    const doc = await PDFDocument.load(await buildOutlinedPdf());
    pruneDestinations(doc, outputs(doc, [2]));
    const titles = await outlineTitles(doc);
    expect(titles).toEqual([
      { title: "One", items: [{ title: "One.a", items: [] }] },
      { title: "Three", items: [] },
      { title: "Closed", items: [] },
    ]);
    expect(count(doc)).toBe(4);
  });

  it("removes first, last and only children", async () => {
    const doc = await PDFDocument.load(await buildOutlinedPdf());
    pruneDestinations(doc, []);
    // Only the item without destination survives.
    expect(await outlineTitles(doc)).toEqual([{ title: "Closed", items: [] }]);
    expect(count(doc)).toBe(1);
  });

  it("removes links to dropped pages", async () => {
    const doc = await PDFDocument.load((await buildAnnotatedPdf()).bytes);
    pruneDestinations(doc, outputs(doc, [0]));
    expect(annotDicts(doc, 0).map(subtypeOf)).not.toContain("Link");
  });
});

describe("addBookmarks", () => {
  const bookmark = (id: string, pageId: string, title: string) => ({
    id,
    pageId,
    title,
    createdAt: "",
  });

  it("appends top-level items after the existing outline", async () => {
    const doc = await PDFDocument.load(await buildOutlinedPdf());
    const pages = outputs(doc, [0, 1, 2]);
    addBookmarks(
      doc,
      [bookmark("b1", "p1", "Mine"), bookmark("b2", "x", "Skipped")],
      new Map(pages.map((p) => [p.model.id, p])),
    );
    expect((await outlineTitles(doc)).map((i) => i.title)).toEqual([
      "One",
      "Two",
      "Three",
      "Closed",
      "Mine",
    ]);
    expect(count(doc)).toBe(6);
  });

  it("creates the outline when the document has none", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const pages = outputs(doc, [0]);
    const byId = new Map(pages.map((p) => [p.model.id, p]));
    addBookmarks(doc, [bookmark("b1", "p0", "Ä first"), bookmark("b2", "p0", "Second")], byId);
    expect((await outlineTitles(doc)).map((i) => i.title)).toEqual(["Ä first", "Second"]);
  });

  it("registers a direct outline dictionary", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.catalog.set(PDFName.of("Outlines"), doc.context.obj({ Type: "Outlines" }));
    const pages = outputs(doc, [0]);
    addBookmarks(doc, [bookmark("b", "p0", "T")], new Map(pages.map((p) => [p.model.id, p])));
    expect((await outlineTitles(doc)).map((i) => i.title)).toEqual(["T"]);
  });

  it("does nothing without bookmarks on exported pages", async () => {
    const doc = await PDFDocument.create();
    addBookmarks(doc, [bookmark("b", "x", "T")], new Map());
    expect(doc.catalog.has(PDFName.of("Outlines"))).toBe(false);
  });
});
