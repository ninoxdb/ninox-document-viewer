import type { Rgb } from "./color";
import type { Point } from "../model/types";

/**
 * Formats a number for a PDF content stream: at most four decimals, no exponent, no `-0`.
 *
 * @param value - Any finite number; non-finite values become 0.
 * @returns The PDF number token.
 * @example
 * pdfNumber(1 / 3); // "0.3333"
 */
export function pdfNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value * 10000) / 10000;
  if (Object.is(rounded, -0) || rounded === 0) return "0";
  return String(rounded);
}

/**
 * Small builder for PDF content stream operators. Appearance streams are written as text because
 * that keeps them readable in tests and avoids pdf-lib's operator objects for simple paths.
 */
export class ContentBuilder {
  private readonly ops: string[] = [];

  /** @returns The content stream source. */
  toString(): string {
    return this.ops.join("\n");
  }

  /** @returns True when no operator was written. */
  isEmpty(): boolean {
    return this.ops.length === 0;
  }

  /**
   * Appends raw operators.
   *
   * @param op - Operator text, e.g. `"/GS0 gs"`.
   * @returns This builder.
   */
  raw(op: string): this {
    this.ops.push(op);
    return this;
  }

  /** @returns This builder after `q`. */
  save(): this {
    return this.raw("q");
  }

  /** @returns This builder after `Q`. */
  restore(): this {
    return this.raw("Q");
  }

  /**
   * @param a - Matrix component a.
   * @param b - Matrix component b.
   * @param c - Matrix component c.
   * @param d - Matrix component d.
   * @param e - Translation x.
   * @param f - Translation y.
   * @returns This builder after `cm`.
   */
  transform(a: number, b: number, c: number, d: number, e: number, f: number): this {
    return this.raw(`${[a, b, c, d, e, f].map(pdfNumber).join(" ")} cm`);
  }

  /**
   * @param color - Stroke colour.
   * @returns This builder after `RG`.
   */
  strokeColor(color: Rgb): this {
    return this.raw(`${color.map(pdfNumber).join(" ")} RG`);
  }

  /**
   * @param color - Fill colour.
   * @returns This builder after `rg`.
   */
  fillColor(color: Rgb): this {
    return this.raw(`${color.map(pdfNumber).join(" ")} rg`);
  }

  /**
   * @param width - Line width in user units.
   * @returns This builder after `w`.
   */
  lineWidth(width: number): this {
    return this.raw(`${pdfNumber(width)} w`);
  }

  /**
   * @param pattern - Dash lengths; empty for a solid line.
   * @returns This builder after `d`.
   */
  dash(pattern: readonly number[]): this {
    return this.raw(`[${pattern.map(pdfNumber).join(" ")}] 0 d`);
  }

  /**
   * Sets round caps and joins, used for free-hand strokes so they look like a pen.
   *
   * @returns This builder after `J` and `j`.
   */
  roundJoins(): this {
    return this.raw("1 J\n1 j");
  }

  /**
   * @param name - ExtGState resource name without slash.
   * @returns This builder after `gs`.
   */
  graphicsState(name: string): this {
    return this.raw(`/${name} gs`);
  }

  /**
   * @param p - Start point.
   * @returns This builder after `m`.
   */
  moveTo(p: Point): this {
    return this.raw(`${pdfNumber(p.x)} ${pdfNumber(p.y)} m`);
  }

  /**
   * @param p - End point.
   * @returns This builder after `l`.
   */
  lineTo(p: Point): this {
    return this.raw(`${pdfNumber(p.x)} ${pdfNumber(p.y)} l`);
  }

  /**
   * @param c1 - First control point.
   * @param c2 - Second control point.
   * @param p - End point.
   * @returns This builder after `c`.
   */
  curveTo(c1: Point, c2: Point, p: Point): this {
    return this.raw(`${[c1.x, c1.y, c2.x, c2.y, p.x, p.y].map(pdfNumber).join(" ")} c`);
  }

  /**
   * Adds a polyline path.
   *
   * @param points - Vertices; nothing is added for an empty list.
   * @param close - Close the subpath.
   * @returns This builder.
   */
  polyline(points: readonly Point[], close: boolean): this {
    if (points.length === 0) return this;
    this.moveTo(points[0]);
    for (const p of points.slice(1)) this.lineTo(p);
    return close ? this.raw("h") : this;
  }

  /**
   * @param x - Left edge.
   * @param y - Bottom edge.
   * @param width - Width.
   * @param height - Height.
   * @returns This builder after `re`.
   */
  rect(x: number, y: number, width: number, height: number): this {
    return this.raw(`${[x, y, width, height].map(pdfNumber).join(" ")} re`);
  }

  /**
   * Adds an ellipse inscribed in a box, built from four Bezier arcs.
   *
   * @param x - Left edge.
   * @param y - Bottom edge.
   * @param width - Width.
   * @param height - Height.
   * @returns This builder.
   */
  ellipse(x: number, y: number, width: number, height: number): this {
    // Control point distance for a quarter circle approximated by one cubic Bezier.
    const k = 0.5522847498;
    const rx = width / 2;
    const ry = height / 2;
    const cx = x + rx;
    const cy = y + ry;
    const ox = rx * k;
    const oy = ry * k;
    return this.moveTo({ x: cx + rx, y: cy })
      .curveTo({ x: cx + rx, y: cy + oy }, { x: cx + ox, y: cy + ry }, { x: cx, y: cy + ry })
      .curveTo({ x: cx - ox, y: cy + ry }, { x: cx - rx, y: cy + oy }, { x: cx - rx, y: cy })
      .curveTo({ x: cx - rx, y: cy - oy }, { x: cx - ox, y: cy - ry }, { x: cx, y: cy - ry })
      .curveTo({ x: cx + ox, y: cy - ry }, { x: cx + rx, y: cy - oy }, { x: cx + rx, y: cy })
      .raw("h");
  }

  /**
   * Adds a rectangle with rounded corners.
   *
   * @param x - Left edge.
   * @param y - Bottom edge.
   * @param width - Width.
   * @param height - Height.
   * @param radius - Corner radius, clamped to half the shorter side.
   * @returns This builder.
   */
  roundedRect(x: number, y: number, width: number, height: number, radius: number): this {
    const r = Math.max(0, Math.min(radius, width / 2, height / 2));
    // Bezier handle length for a quarter circle.
    const k = r * 0.5522847498;
    const right = x + width;
    const top = y + height;
    return this.moveTo({ x: x + r, y })
      .lineTo({ x: right - r, y })
      .curveTo({ x: right - r + k, y }, { x: right, y: y + r - k }, { x: right, y: y + r })
      .lineTo({ x: right, y: top - r })
      .curveTo({ x: right, y: top - r + k }, { x: right - r + k, y: top }, { x: right - r, y: top })
      .lineTo({ x: x + r, y: top })
      .curveTo({ x: x + r - k, y: top }, { x, y: top - r + k }, { x, y: top - r })
      .lineTo({ x, y: y + r })
      .curveTo({ x, y: y + r - k }, { x: x + r - k, y }, { x: x + r, y })
      .raw("h");
  }

  /**
   * Paints the current path.
   *
   * @param fill - Fill the path.
   * @param stroke - Stroke the path.
   * @returns This builder after `B`, `f`, `S` or `n`.
   */
  paint(fill: boolean, stroke: boolean): this {
    return this.raw(fill && stroke ? "B" : fill ? "f" : stroke ? "S" : "n");
  }

  /**
   * Clips to the current path and discards it.
   *
   * @returns This builder after `W n`.
   */
  clip(): this {
    return this.raw("W n");
  }
}
