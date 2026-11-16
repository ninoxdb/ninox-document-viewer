import type { LineEnding, Point } from "../model/types";

/** One quadrilateral of a text markup annotation. */
export interface Quad {
  tl: Point;
  tr: Point;
  bl: Point;
  br: Point;
}

/**
 * Splits a flat quad point list (TL, TR, BL, BR order) into quads.
 *
 * @param quadPoints - 8 numbers per quad; a trailing incomplete quad is ignored.
 * @returns The quads.
 */
export function toQuads(quadPoints: readonly number[]): Quad[] {
  const quads: Quad[] = [];
  for (let i = 0; i + 7 < quadPoints.length; i += 8) {
    const q = quadPoints;
    quads.push({
      tl: { x: q[i], y: q[i + 1] },
      tr: { x: q[i + 2], y: q[i + 3] },
      bl: { x: q[i + 4], y: q[i + 5] },
      br: { x: q[i + 6], y: q[i + 7] },
    });
  }
  return quads;
}

const fmt = (n: number) => Number(n.toFixed(2));
const lerp = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/**
 * SVG path of a polygon through the quad's corners.
 *
 * @param q - The quad.
 * @returns Path data.
 */
export function quadPath(q: Quad): string {
  return `M${fmt(q.tl.x)} ${fmt(q.tl.y)}L${fmt(q.tr.x)} ${fmt(q.tr.y)}L${fmt(q.br.x)} ${fmt(q.br.y)}L${fmt(q.bl.x)} ${fmt(q.bl.y)}Z`;
}

/**
 * Line for underline (near the bottom) or strike-out (through the middle).
 *
 * @param q - The quad.
 * @param position - 0 = bottom edge, 1 = top edge.
 * @returns Start and end point.
 */
export function quadLine(q: Quad, position: number): [Point, Point] {
  return [lerp(q.bl, q.tl, position), lerp(q.br, q.tr, position)];
}

/**
 * Zig-zag path along the bottom of a quad for squiggly underlines.
 *
 * @param q - The quad.
 * @returns Path data.
 */
export function squigglyPath(q: Quad): string {
  const height = Math.hypot(q.tl.x - q.bl.x, q.tl.y - q.bl.y);
  const length = Math.hypot(q.br.x - q.bl.x, q.br.y - q.bl.y);
  const amplitude = Math.max(1, height * 0.08);
  const steps = Math.max(2, Math.round(length / (amplitude * 2)));
  const base = lerp(q.bl, q.tl, 0.08);
  const end = lerp(q.br, q.tr, 0.08);
  const ux = (q.tl.x - q.bl.x) / (height || 1);
  const uy = (q.tl.y - q.bl.y) / (height || 1);
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const p = lerp(base, end, i / steps);
    const offset = i % 2 === 0 ? 0 : amplitude;
    d += `${i === 0 ? "M" : "L"}${fmt(p.x + ux * offset)} ${fmt(p.y + uy * offset)}`;
  }
  return d;
}

/**
 * Smooth SVG path through free-hand points using quadratic curves between midpoints.
 *
 * @param points - Stroke points.
 * @returns Path data; a single point becomes a tiny line so round caps show a dot.
 */
export function smoothPath(points: readonly Point[]): string {
  if (points.length === 0) return "";
  const first = points[0];
  if (points.length === 1) return `M${fmt(first.x)} ${fmt(first.y)}l0.01 0`;
  if (points.length === 2) {
    return `M${fmt(first.x)} ${fmt(first.y)}L${fmt(points[1].x)} ${fmt(points[1].y)}`;
  }
  let d = `M${fmt(first.x)} ${fmt(first.y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const mid = lerp(points[i], points[i + 1], 0.5);
    d += `Q${fmt(points[i].x)} ${fmt(points[i].y)} ${fmt(mid.x)} ${fmt(mid.y)}`;
  }
  const last = points[points.length - 1];
  return `${d}L${fmt(last.x)} ${fmt(last.y)}`;
}

/**
 * SVG path of a line ending (arrow head, circle, …) at `tip`, pointing away from `from`.
 *
 * @param style - Ending style.
 * @param tip - End point of the line.
 * @param from - The other end, gives the direction.
 * @param width - Stroke width; endings scale with it.
 * @returns Path data and whether it should be filled; empty path for `None`.
 */
export function lineEndingPath(
  style: LineEnding,
  tip: Point,
  from: Point,
  width: number,
): { d: string; closed: boolean } {
  const size = Math.max(width * 3, 6);
  const len = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
  const ux = (tip.x - from.x) / len;
  const uy = (tip.y - from.y) / len;
  const at = (along: number, across: number): Point => ({
    x: tip.x + ux * along - uy * across,
    y: tip.y + uy * along + ux * across,
  });
  const path = (pts: Point[], close: boolean) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"}${fmt(p.x)} ${fmt(p.y)}`).join("") +
    (close ? "Z" : "");
  const half = size / 2;
  switch (style) {
    case "OpenArrow":
      return { d: path([at(-size, half), at(0, 0), at(-size, -half)], false), closed: false };
    case "ClosedArrow":
      return { d: path([at(-size, half), at(0, 0), at(-size, -half)], true), closed: true };
    case "ROpenArrow":
      return { d: path([at(size, half), at(0, 0), at(size, -half)], false), closed: false };
    case "RClosedArrow":
      return { d: path([at(size, half), at(0, 0), at(size, -half)], true), closed: true };
    case "Square":
      return {
        d: path([at(-half, -half), at(half, -half), at(half, half), at(-half, half)], true),
        closed: true,
      };
    case "Diamond":
      return {
        d: path([at(-half, 0), at(0, half), at(half, 0), at(0, -half)], true),
        closed: true,
      };
    case "Circle": {
      const r = fmt(half);
      return {
        d: `M${fmt(tip.x - half)} ${fmt(tip.y)}a${r} ${r} 0 1 0 ${fmt(size)} 0a${r} ${r} 0 1 0 ${fmt(-size)} 0Z`,
        closed: true,
      };
    }
    case "Butt":
      return { d: path([at(0, half), at(0, -half)], false), closed: false };
    case "Slash":
      return { d: path([at(-half * 0.5, -half), at(half * 0.5, half)], false), closed: false };
    default:
      return { d: "", closed: false };
  }
}

/**
 * Splits text into lines that fit a width, breaking at spaces and inside words that are too long.
 *
 * @param text - Text with optional hard line breaks.
 * @param maxWidth - Available width.
 * @param measure - Returns the width of a string in the same unit as `maxWidth`.
 * @returns The wrapped lines.
 */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const candidate = line === "" ? word : `${line} ${word}`;
      if (measure(candidate) <= maxWidth || (line === "" && measure(word) <= maxWidth)) {
        line = candidate;
        continue;
      }
      if (line !== "") lines.push(line);
      let rest = word;
      while (measure(rest) > maxWidth && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && measure(rest.slice(0, cut)) > maxWidth) cut--;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}
