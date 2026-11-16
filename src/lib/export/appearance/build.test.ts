// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../../tests/fixtures/export/context";
import { everyAnnotation } from "../../../../tests/fixtures/export/builders";
import { buildAppearance, SUBTYPES } from "./build";

describe("buildAppearance", () => {
  it("builds an appearance for every annotation type", async () => {
    const { ctx } = await makeTestContext();
    for (const annotation of everyAnnotation("page-1")) {
      const built = await buildAppearance(ctx, annotation);
      expect(built?.stream, annotation.type).toBeDefined();
    }
  });
});

describe("SUBTYPES", () => {
  it("maps model types to PDF subtypes", () => {
    expect(SUBTYPES.note).toBe("Text");
    expect(SUBTYPES.polyline).toBe("PolyLine");
    expect(SUBTYPES.strikeout).toBe("StrikeOut");
  });
});
