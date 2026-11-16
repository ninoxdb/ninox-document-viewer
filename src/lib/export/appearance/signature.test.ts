// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../../tests/fixtures/export/context";
import { streamText } from "../../../../tests/fixtures/export/inspect";
import { makeWidget } from "../../../../tests/fixtures/factories";
import { signatureAppearance } from "./signature";

describe("signatureAppearance", () => {
  it("draws background and border in widget space", async () => {
    const { ctx } = await makeTestContext();
    const widget = makeWidget({
      type: "signature",
      rect: [100, 100, 200, 150],
      backgroundColor: "#FFFFFF",
      borderColor: "#000000",
    });
    const text = streamText(ctx.doc, signatureAppearance(ctx.doc, widget));
    expect(text).toContain("0 0 100 50 re\nf");
    expect(text).toContain("0.5 0.5 99 49 re\nS");
  });

  it("draws nothing without colours", async () => {
    const { ctx } = await makeTestContext();
    const widget = makeWidget({ type: "signature", backgroundColor: null, borderColor: null });
    expect(streamText(ctx.doc, signatureAppearance(ctx.doc, widget))).toBe("");
  });
});
