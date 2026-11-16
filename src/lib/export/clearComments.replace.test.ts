// @vitest-environment node
// pdf-lib export with Node fonts, like the other export tests.
/**
 * spec-comments-panel CP4 (G3), guard: "Clear all comments" removes the user's own Replace text
 * mark completely. It is one caret with `replaced`, so after `clearComments` the model holds no
 * strike-out for it and a PDF export writes neither its `/Caret` nor its grouped `/StrikeOut`.
 */
import { PDFDocument } from "@cantoo/pdf-lib";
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
import { isOwnedBy } from "../annotations/ownership";
import { clearComments } from "../model/mutations";
import type { CaretAnnotation, DocumentModel } from "../model/types";
import { buildPdf } from "./buildPdf";

const page = pdfPage("page-1", "main", 0, { width: 600, height: 800 });
const ME = { authorId: "u-me" };

function replaceMark(overrides: Partial<CaretAnnotation> = {}): CaretAnnotation {
  return makeAnnotation<CaretAnnotation>({
    type: "caret",
    pageId: page.id,
    rect: [100, 600, 220, 620],
    symbol: "None",
    rd: [0, 0, 0, 0],
    replaced: { quadPoints: [100, 620, 220, 620, 100, 600, 220, 600] },
    contents: "new wording",
    author: "Me",
    authorId: ME.authorId,
    ...overrides,
  });
}

async function exportedSubtypes(model: DocumentModel): Promise<(string | undefined)[]> {
  const bytes = await buildSourcePdf({ sizes: [[600, 800]] });
  const source = makeSource(bytes);
  const { bytes: out } = await buildPdf(
    model,
    new Map([[source.key, source]]),
    makeExportOptions(),
    nodeFontProvider(),
  );
  return annotDicts(await PDFDocument.load(out), 0).map(subtypeOf);
}

describe("clearComments on a Replace text mark (CP4, guard)", { timeout: 60000 }, () => {
  it("exports the mark as Caret plus StrikeOut before clearing (control)", async () => {
    const types = await exportedSubtypes(
      makeModel({ pages: [page], annotations: [replaceMark()] }),
    );

    expect(types).toContain("Caret");
    expect(types).toContain("StrikeOut");
  });

  it("removes the user's own mark from the model; the export has neither Caret nor StrikeOut", async () => {
    const mark = replaceMark();
    const model = makeModel({ pages: [page], annotations: [mark] });

    const cleared = clearComments(model, (a) => isOwnedBy(a, ME));

    expect(cleared.annotations.find((a) => a.id === mark.id)).toBeUndefined();
    expect(cleared.annotations.some((a) => a.type === "strikeout")).toBe(false);
    const types = await exportedSubtypes(cleared);
    expect(types).not.toContain("Caret");
    expect(types).not.toContain("StrikeOut");
  });
});
