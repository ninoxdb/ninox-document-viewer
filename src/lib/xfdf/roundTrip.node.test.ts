// @vitest-environment node
// The ADR 0005 round-trip guarantees, here without a DOM: XFDF must work in Node.js (headless core).
import { describe, expect, it } from "vitest";
import { makeModel, makePage } from "../../../tests/fixtures/factories";
import {
  ALL_ANNOTATION_TYPES,
  arbitraryAnnotation,
  createRandom,
} from "../../../tests/fixtures/xfdf/arbitrary";
import { HOST_SAMPLE_XFDF } from "../../../tests/fixtures/xfdf/hostSample";
import { parseXfdf } from "./parseXfdf";
import { serializeXfdf } from "./serializeXfdf";

describe("XFDF without a DOM", () => {
  it("has no DOMParser here", () => {
    expect(typeof (globalThis as { DOMParser?: unknown }).DOMParser).toBe("undefined");
  });

  it("round-trips the host sample", () => {
    const pages = [makePage({ id: "page-1" })];
    const original = parseXfdf(HOST_SAMPLE_XFDF, pages);
    expect(original.annotations.length).toBeGreaterThan(0);
    const model = makeModel({ pages, annotations: original.annotations });
    expect(parseXfdf(serializeXfdf(model), pages).annotations).toEqual(original.annotations);
  });

  it.each(ALL_ANNOTATION_TYPES)("round-trips random %s annotations", (type) => {
    const random = createRandom(type.length * 7919 + type.charCodeAt(0));
    const pages = [makePage({ id: "page-1" }), makePage({ id: "page-2" })];
    const annotations = Array.from({ length: 40 }, (_, index) =>
      arbitraryAnnotation(random, type, random.pick(["page-1", "page-2"]), index),
    );
    const result = parseXfdf(serializeXfdf(makeModel({ pages, annotations })), pages);
    expect(result.warnings).toEqual([]);
    expect(result.annotations).toEqual(annotations);
  });
});
