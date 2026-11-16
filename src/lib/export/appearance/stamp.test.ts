// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../../tests/fixtures/export/context";
import { TINY_PNG } from "../../../../tests/fixtures/export/builders";
import { streamDict, streamText } from "../../../../tests/fixtures/export/inspect";
import { makeAnnotation } from "../../../../tests/fixtures/factories";
import type { StampAnnotation, StampAppearance } from "../../model/types";
import { buildStampAppearance, contentBox } from "./stamp";

function stamp(appearance: StampAppearance, overrides: Partial<StampAnnotation> = {}) {
  return makeAnnotation<StampAnnotation>({
    type: "stamp",
    rect: [100, 100, 220, 144],
    appearance,
    isSignature: false,
    rotation: 0,
    ...overrides,
  });
}

const PNG_URL = `data:image/png;base64,${btoa(String.fromCharCode(...TINY_PNG))}`;

describe("contentBox", () => {
  it("keeps the box for 0 and 180 degrees and swaps it for 90 and 270", () => {
    expect(contentBox([0, 0, 120, 40], 0)).toEqual({ width: 120, height: 40 });
    const half = contentBox([0, 0, 120, 40], 180);
    expect(half.width).toBeCloseTo(120);
    const quarter = contentBox([0, 0, 40, 120], 90);
    expect(quarter.width).toBeCloseTo(120);
    expect(quarter.height).toBeCloseTo(40);
  });

  it("inverts the rotated bounding box for moderate angles", () => {
    const box = contentBox(
      [
        0,
        0,
        100 * Math.cos(Math.PI / 12) + 20 * Math.sin(Math.PI / 12),
        100 * Math.sin(Math.PI / 12) + 20 * Math.cos(Math.PI / 12),
      ],
      15,
    );
    expect(box.width).toBeCloseTo(100);
    expect(box.height).toBeCloseTo(20);
  });

  it("scales the content to fit near 45 degrees", () => {
    const box = contentBox([0, 0, 100, 50], 45);
    // Rotated by 45°, a 2:1 box needs to shrink to 47 × 24 to fit into 100 × 50.
    expect(box.width).toBeCloseTo(47.14, 1);
    expect(box.width / box.height).toBeCloseTo(2);
  });
});

describe("buildStampAppearance", () => {
  it("draws a text stamp with rounded border, label and sub-label", async () => {
    const { ctx } = await makeTestContext();
    const built = await buildStampAppearance(
      ctx,
      stamp({ kind: "text", label: "APPROVED", subLabel: "Jane, 01.01.2026", color: "#15803D" }),
    );
    const text = streamText(ctx.doc, built?.stream as never);
    expect(text.match(/ Tj/g)).toHaveLength(2);
    expect(text).toContain("/F0");
    expect(text).toContain("/F1");
    expect(text.split("\n").filter((op) => op.endsWith(" c"))).toHaveLength(4);
    expect(built?.entries[0][1].toString()).toBe("/APPROVED");
  });

  it("centres a text stamp without sub-label", async () => {
    const { ctx } = await makeTestContext();
    const built = await buildStampAppearance(
      ctx,
      stamp({ kind: "text", label: "!!!", color: "#000000" }, { opacity: 0.5 }),
    );
    const text = streamText(ctx.doc, built?.stream as never);
    expect(text.match(/ Tj/g)).toHaveLength(1);
    expect(text).toContain("/GS0 gs");
    expect(built?.entries[0][1].toString()).toBe("/Image");
  });

  it("rotates the content clockwise around the centre", async () => {
    const { ctx } = await makeTestContext();
    const built = await buildStampAppearance(
      ctx,
      stamp(
        { kind: "text", label: "X", color: "#000000" },
        { rect: [0, 0, 40, 120], rotation: 90 },
      ),
    );
    expect(streamText(ctx.doc, built?.stream as never)).toContain("0 -1 1 0 20 60 cm");
  });

  it("draws image stamps", async () => {
    const { ctx } = await makeTestContext();
    const built = await buildStampAppearance(
      ctx,
      stamp({ kind: "image", dataUrl: PNG_URL }, { isSignature: true }),
    );
    expect(streamText(ctx.doc, built?.stream as never)).toContain("/Im0 Do");
    expect(streamDict(ctx.doc, built?.stream as never).toString()).toContain("/Im0");
    expect(built?.entries[0][1].toString()).toBe("/Signature");
  });

  it("returns undefined for image stamps that are not PNG or JPEG", async () => {
    const { ctx } = await makeTestContext();
    expect(
      await buildStampAppearance(
        ctx,
        stamp({ kind: "image", dataUrl: "data:image/webp;base64,UklGRg==" }),
      ),
    ).toBeUndefined();
    expect(
      await buildStampAppearance(ctx, stamp({ kind: "image", dataUrl: "nonsense" })),
    ).toBeUndefined();
  });

  it("draws ink stamps with their proportions", async () => {
    const { ctx } = await makeTestContext();
    const built = await buildStampAppearance(
      ctx,
      stamp({
        kind: "ink",
        strokes: [
          [
            { x: 0, y: 0 },
            { x: 1, y: 1 },
          ],
          [{ x: 0.5, y: 0.5 }],
          [],
        ],
        color: "#0000FF",
        strokeWidth: 2,
        aspectRatio: 1,
      }),
    );
    const text = streamText(ctx.doc, built?.stream as never);
    // A square drawing in a 120 × 44 box is 44 wide and centred horizontally.
    expect(text).toContain("38 44 m\n82 0 l");
    expect(text).toContain("60 22 m\n60 22 l");
  });

  it("uses the box proportions when the ink has no aspect ratio", async () => {
    const { ctx } = await makeTestContext();
    const built = await buildStampAppearance(
      ctx,
      stamp({ kind: "ink", strokes: [], color: "#000000", strokeWidth: 1, aspectRatio: 0 }),
    );
    expect(streamText(ctx.doc, built?.stream as never)).not.toContain(" S");
  });
});
