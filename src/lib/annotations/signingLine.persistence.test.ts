/**
 * Spec sign-record SL5 (model and `.xfdf` side): a stamp's `signingLine` survives undo/redo and the
 * `.xfdf` round trip (ndv-data); an untrusted ndv-data value longer than 300 characters is dropped
 * while the stamp is kept; paste drops the line like replies and status (r1 finding 2).
 * The PDF embed/import side is in `src/lib/export/stampReimport.signingLine.test.ts`.
 */
import { describe, expect, it, vi } from "vitest";
import { makeAnnotation, makeModel, makePage } from "../../../tests/fixtures/factories";
import { customData, xfdfElement } from "../../../tests/fixtures/xfdf/xfdf";
import { createHistory } from "../history";
import type { StampAnnotation } from "../model/types";
import { parseXfdf } from "../xfdf/parseXfdf";
import { readAnnotationElement } from "../xfdf/readElement";
import { serializeXfdf } from "../xfdf/serializeXfdf";
import { createViewerStore, selectDoc } from "../../state/store";
import { copyAnnotations, pasteAnnotations } from "./clipboard";

type SignedStamp = StampAnnotation & { signingLine?: string };

const LINE = "Signed with NinoxDocumentViewer | Anna Berg [u-anna] | 2026-03-04 05:06 UTC";
const APPEARANCE: StampAnnotation["appearance"] = {
  kind: "ink",
  strokes: [
    [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
  ],
  color: "#1D4ED8",
  strokeWidth: 1,
  aspectRatio: 3,
};

function signed(overrides: Partial<SignedStamp> = {}): SignedStamp {
  return makeAnnotation<SignedStamp>({
    type: "stamp",
    id: "sig-1",
    pageId: "page-1",
    rect: [100, 100, 220, 146],
    appearance: APPEARANCE,
    isSignature: true,
    rotation: 0,
    signingLine: LINE,
    ...overrides,
  });
}

describe("signingLine persistence (SL5)", () => {
  it("survives undo and redo", () => {
    const store = createViewerStore();
    const doc = makeModel({ annotations: [signed()] });
    store.setState({ history: createHistory(doc), savedDoc: doc });
    store.getState().commit((d) => ({
      ...d,
      annotations: d.annotations.map((a) => ({ ...a, rect: [110, 110, 230, 156] as const })),
    }));

    store.getState().undo();
    expect((selectDoc(store.getState())!.annotations[0] as SignedStamp).signingLine).toBe(LINE);
    store.getState().redo();
    const moved = selectDoc(store.getState())!.annotations[0] as SignedStamp;
    expect(moved.rect).toEqual([110, 110, 230, 156]);
    expect(moved.signingLine).toBe(LINE);
  });

  it("survives the .xfdf round trip", () => {
    const model = makeModel({ annotations: [signed()] });

    const back = parseXfdf(serializeXfdf(model), model.pages).annotations;

    expect(back).toHaveLength(1);
    expect((back[0] as SignedStamp).signingLine).toBe(LINE);
  });

  it("writes no line for a stamp without one (guard)", () => {
    const model = makeModel({ annotations: [signed({ signingLine: undefined })] });

    const xml = serializeXfdf(model);

    expect(xml).not.toContain("signingLine");
    expect((parseXfdf(xml, model.pages).annotations[0] as SignedStamp).signingLine).toBeUndefined();
  });

  describe("untrusted ndv-data from a foreign .xfdf", () => {
    const COMMON = `page="0" rect="10,20,130,66" name="s1" title="Anna Berg" subject="Signature"`;
    const read = (signingLine: unknown) => {
      const warn = vi.fn();
      const xml = `<stamp ${COMMON}>${customData({
        "ndv-data": JSON.stringify({ appearance: APPEARANCE, isSignature: true, signingLine }),
      })}</stamp>`;
      return readAnnotationElement(xfdfElement(xml), "page-1", warn) as SignedStamp | null;
    };

    it("keeps a line of exactly 300 characters", () => {
      const value = "x".repeat(300);

      expect(read(value)?.signingLine).toBe(value);
    });

    it("drops a line over 300 characters and keeps the stamp", () => {
      const stamp = read("x".repeat(301));

      expect(stamp?.type).toBe("stamp");
      expect(stamp?.appearance).toEqual(APPEARANCE);
      expect(stamp?.signingLine).toBeUndefined();
    });

    it("drops a line that is not a string and keeps the stamp", () => {
      const stamp = read({ text: LINE });

      expect(stamp?.type).toBe("stamp");
      expect(stamp?.signingLine).toBeUndefined();
    });
  });

  it("paste drops the line and keeps the signature", () => {
    copyAnnotations([signed()]);

    const [pasted] = pasteAnnotations(makePage({ id: "page-1", width: 600, height: 800 }), {
      author: "Ben",
      now: "2026-11-10T10:00:00.000Z",
    }) as SignedStamp[];

    expect(pasted.type).toBe("stamp");
    expect(pasted.appearance).toEqual(APPEARANCE);
    expect(pasted.isSignature).toBe(true);
    expect(pasted).not.toHaveProperty("signingLine");
  });
});
