// @vitest-environment node
import { PDFDict, PDFName } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../../tests/fixtures/export/context";
import { streamDict, streamText } from "../../../../tests/fixtures/export/inspect";
import { ContentBuilder } from "../content";
import { registerAppearance, transparencyFor } from "./stream";

describe("registerAppearance", () => {
  it("registers a form XObject with the rectangle as bounding box", async () => {
    const { ctx } = await makeTestContext();
    const ref = registerAppearance(ctx.doc, [1, 2, 3, 4], new ContentBuilder().raw("0 0 m"));
    const dict = streamDict(ctx.doc, ref);
    expect(dict.get(PDFName.of("Subtype"))).toBe(PDFName.of("Form"));
    expect(dict.lookup(PDFName.of("BBox"))?.toString()).toBe("[ 1 2 3 4 ]");
    expect(streamText(ctx.doc, ref)).toBe("0 0 m");
  });

  it("writes font, image and graphics state resources", async () => {
    const { ctx } = await makeTestContext();
    const target = ctx.doc.context.register(ctx.doc.context.obj({}));
    const ref = registerAppearance(ctx.doc, [0, 0, 1, 1], new ContentBuilder(), {
      fonts: { F0: target },
      images: { Im0: target },
      graphicsStates: {
        GS0: { opacity: 0.5, multiply: true },
        GS1: { opacity: 0.2, multiply: false },
      },
    });
    const resources = streamDict(ctx.doc, ref).lookup(PDFName.of("Resources"), PDFDict);
    expect(resources.lookup(PDFName.of("Font"), PDFDict).get(PDFName.of("F0"))).toBe(target);
    expect(resources.lookup(PDFName.of("XObject"), PDFDict).get(PDFName.of("Im0"))).toBe(target);
    const states = resources.lookup(PDFName.of("ExtGState"), PDFDict);
    expect(states.lookup(PDFName.of("GS0"), PDFDict).get(PDFName.of("BM"))).toBe(
      PDFName.of("Multiply"),
    );
    expect(states.lookup(PDFName.of("GS1"), PDFDict).has(PDFName.of("BM"))).toBe(false);
  });
});

describe("transparencyFor", () => {
  it("returns nothing for opaque normal painting", () => {
    expect(transparencyFor(1, false, undefined)).toBeUndefined();
  });

  it("returns a state for partial opacity or multiply", () => {
    expect(transparencyFor(0.5, false, 2)).toEqual({ opacity: 0.5, multiply: false });
    expect(transparencyFor(1, true, undefined)).toEqual({ opacity: 1, multiply: true });
    expect(transparencyFor(-1, false, 3)).toEqual({ opacity: 0, multiply: false });
  });

  it("never returns a state for PDF/A-1", () => {
    expect(transparencyFor(0.5, true, 1)).toBeUndefined();
  });
});
