/**
 * Spec sign-record SL4 (screen side): `AnnotationShape` draws a stamp's `signingLine` at the bottom
 * of the stamp box like `stamp.ts` does: 5 pt, 4 pt when it does not fit, at most 2 lines, then cut
 * at a part boundary starting with `[userId]`; in the ink colour, #000000 for image signatures;
 * rotated with the box. A stamp without the field draws no extra text.
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeAnnotation } from "../../../tests/fixtures/factories";
import type { StampAnnotation, StampAppearance } from "../../lib/model/types";
import { AnnotationShape } from "./AnnotationShape";

type SignedStamp = StampAnnotation & { signingLine?: string };

const PARTS = ["Signed with NinoxDocumentViewer", "Anna Berg", "[u-anna]", "2026-03-04 05:06 UTC"];
const LINE = `${PARTS[0]} | ${PARTS[1]} ${PARTS[2]} | ${PARTS[3]}`;
const INK: StampAppearance = {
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
const PNG_URL = "data:image/png;base64,iVBORw0KGgo=";

function draw(overrides: Partial<SignedStamp>, appearance: StampAppearance = INK) {
  const stamp = makeAnnotation<SignedStamp>({
    type: "stamp",
    rect: [0, 0, 400, 60],
    appearance,
    isSignature: true,
    rotation: 0,
    ...overrides,
  });
  const { container } = render(
    <svg>
      <AnnotationShape annotation={stamp} />
    </svg>,
  );
  return container;
}

/** Rendered text lines: each `<tspan>` of a `<text>`, or the `<text>` itself. */
function lines(container: HTMLElement): Element[] {
  return [...container.querySelectorAll("text")].flatMap((text) => {
    const spans = [...text.querySelectorAll("tspan")];
    return spans.length > 0 ? spans : [text];
  });
}

/** Like {@link lines}, failing when nothing is drawn. */
function drawnLines(container: HTMLElement): Element[] {
  const drawn = lines(container);
  expect(drawn.length, "no signing line drawn").toBeGreaterThan(0);
  return drawn;
}

const textOf = (container: HTMLElement) =>
  lines(container)
    .map((l) => l.textContent ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

/** Font size in px/pt from the `font-size` attribute or the inline style of the line or its `<text>`. */
function fontSize(el: Element): number | undefined {
  for (const node of [el, el.closest("text")]) {
    if (!node) continue;
    const attr = node.getAttribute("font-size");
    if (attr) return parseFloat(attr);
    const style = (node as SVGElement).style;
    if (style?.fontSize) return parseFloat(style.fontSize);
    const match = style?.font?.match(/(\d+(?:\.\d+)?)px/);
    if (match) return Number(match[1]);
  }
  return undefined;
}

function fill(el: Element): string | undefined {
  for (const node of [el, el.closest("text"), el.closest("g")]) {
    const value = node?.getAttribute("fill") ?? (node as SVGElement | null)?.style?.fill;
    if (value) return value.toUpperCase();
  }
  return undefined;
}

describe("AnnotationShape signing line (SL4)", () => {
  it("draws no text for a signature without a line (guard)", () => {
    expect(lines(draw({}))).toHaveLength(0);
  });

  it("draws the whole line on one line at 5 pt when it fits", () => {
    const container = draw({ signingLine: LINE });

    const drawn = lines(container);
    expect(drawn).toHaveLength(1);
    expect(textOf(container)).toBe(LINE);
    expect(fontSize(drawn[0])).toBe(5);
  });

  it("sits at the bottom of the box", () => {
    const container = draw({ signingLine: LINE, rect: [0, 0, 400, 60] });

    const [line] = drawnLines(container);
    const y = Number(line.getAttribute("y") ?? line.closest("text")?.getAttribute("y"));
    // The stamp is drawn top-down (y grows downwards inside its group).
    expect(y).toBeGreaterThan(60 / 2);
  });

  it("uses the ink colour for an ink signature", () => {
    const [line] = drawnLines(draw({ signingLine: LINE }));

    expect(fill(line)).toBe("#1D4ED8");
  });

  it("uses black for an image signature", () => {
    const [line] = drawnLines(draw({ signingLine: LINE }, { kind: "image", dataUrl: PNG_URL }));

    expect(fill(line)).toBe("#000000");
  });

  it("rotates the line with the box", () => {
    const container = draw({ signingLine: LINE, rotation: 90, rect: [0, 0, 60, 400] });

    const [line] = drawnLines(container);
    expect(line.closest("g[transform*='rotate(90']")).not.toBeNull();
  });

  it("wraps to at most two lines and never above 5 pt in a narrow box", () => {
    const container = draw({ signingLine: LINE, rect: [0, 0, 90, 40] });

    const drawn = lines(container);
    expect(drawn.length).toBeGreaterThanOrEqual(1);
    expect(drawn.length).toBeLessThanOrEqual(2);
    for (const line of drawn) expect(fontSize(line)).toBeLessThanOrEqual(5);
    expect(drawn.some((line) => fontSize(line) === 4)).toBe(true);
  });

  it("cuts at a part boundary, dropping [userId] first, when two lines do not fit", () => {
    const userId = `[${"9".repeat(40)}]`;
    const long = `${PARTS[0]} | ${PARTS[1]} ${userId} | ${PARTS[3]}`;

    const container = draw({ signingLine: long, rect: [0, 0, 80, 40] });

    const drawn = lines(container);
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.length).toBeLessThanOrEqual(2);
    const text = textOf(container);
    expect(text).not.toContain("9999");
    // Only whole parts and separators remain.
    const rest = [PARTS[0], PARTS[1], PARTS[3]].reduce(
      (left, part) => left.replace(part, ""),
      text,
    );
    expect(rest.replace(/[|\s]/g, "")).toBe("");
  });
});
