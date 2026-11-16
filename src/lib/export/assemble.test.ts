// @vitest-environment node
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import {
  buildAnnotatedPdf,
  buildFormPdf,
  buildSourcePdf,
  fileSource,
  loadedSource,
  pdfPage,
  TINY_PNG,
} from "../../../tests/fixtures/export/builders";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import { makePage } from "../../../tests/fixtures/factories";
import type { PageRef } from "../model/types";
import { assemblePages } from "./assemble";
import type { LoadedSource } from "./sources";

async function assemble(
  pages: PageRef[],
  pageIndices: number[],
  loaded: LoadedSource[],
  opaqueImages = false,
) {
  const primary = loaded.find((s) => s.isPrimary);
  const doc = primary?.doc ?? (await PDFDocument.create());
  const png = { ...fileSource("png", TINY_PNG, "image/png"), kind: "image" as const };
  const result = await assemblePages({
    doc,
    pages,
    pageIndices,
    loaded: new Map(loaded.map((s) => [s.key, s])),
    sources: new Map([["png", png]]),
    opaqueImages,
    warn: () => undefined,
  });
  return { doc, ...result };
}

describe("assemblePages", () => {
  it("reorders primary pages in place and deletes unselected ones", async () => {
    const doc = await PDFDocument.load(
      await buildSourcePdf({
        sizes: [
          [10, 10],
          [20, 20],
          [30, 30],
        ],
      }),
    );
    const refs = doc.getPages().map((p) => p.ref);
    const pages = [0, 1, 2].map((i) => pdfPage(`p${i}`, "main", i));

    const { outputPages } = await assemble(pages, [2, 0], [loadedSource(doc)]);

    expect(doc.getPages().map((p) => p.ref)).toEqual([refs[2], refs[0]]);
    expect(outputPages.map((p) => p.model.id)).toEqual(["p2", "p0"]);
    expect(doc.context.lookup(refs[1])).toBeUndefined();
  });

  it("clones reused pages with their markup annotations but without widgets", async () => {
    const annotated = await PDFDocument.load((await buildAnnotatedPdf()).bytes);
    const form = await PDFDocument.load((await buildFormPdf()).bytes);
    const pages = [
      pdfPage("a", "main", 0),
      pdfPage("b", "main", 0),
      pdfPage("c", "form", 0),
      pdfPage("d", "form", 0),
    ];

    const { doc, copiers } = await assemble(
      pages,
      [0, 1, 2, 3],
      [loadedSource(annotated), loadedSource(form, { key: "form", isPrimary: false })],
    );

    expect(annotDicts(doc, 1).map(subtypeOf)).toEqual(["Square", "Text", "Link"]);
    expect(annotDicts(doc, 1)[0]).not.toBe(annotDicts(doc, 0)[0]);
    expect(annotDicts(doc, 2)).toHaveLength(6);
    expect(annotDicts(doc, 3)).toHaveLength(0);
    expect(copiers.has("form")).toBe(true);
    doc.getPage(1).drawRectangle({ x: 0, y: 0, width: 1, height: 1 });
    const contents = (i: number) => doc.getPage(i).node.Contents()?.toString();
    expect(contents(1)).not.toBe(contents(0));
  });

  it("clones pages whose content is a single stream", async () => {
    const doc = await PDFDocument.load(await buildSourcePdf({ sizes: [[10, 10]] }));
    doc.getPage(0).node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream("")));
    const { outputPages } = await assemble(
      [pdfPage("a", "main", 0), pdfPage("b", "main", 0)],
      [0, 1],
      [loadedSource(doc)],
    );
    expect(outputPages).toHaveLength(2);
  });

  it("creates image pages, flattening transparency when asked", async () => {
    const pages = [
      makePage({ id: "i", source: { kind: "image", sourceKey: "png" }, width: 2, height: 2 }),
    ];
    const { doc } = await assemble(pages, [0], [], true);
    expect(doc.getPageCount()).toBe(1);
    expect(new TextDecoder("latin1").decode(await doc.save())).not.toContain("/SMask");
  });

  it("rotates every page by base plus user rotation", async () => {
    const doc = await PDFDocument.load(await buildSourcePdf({ sizes: [[10, 10]] }));
    const pages = [
      pdfPage("a", "main", 0, { baseRotation: 270, rotation: 180 }),
      makePage({ id: "b", source: { kind: "blank" }, rotation: 90 }),
    ];
    await assemble(pages, [0, 1], [loadedSource(doc)]);
    expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([90, 90]);
  });
});
