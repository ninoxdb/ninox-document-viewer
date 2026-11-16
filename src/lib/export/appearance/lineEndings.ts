import type { LineEnding, Point } from "../../model/types";
import type { ContentBuilder } from "../content";

/** How a line ending is painted. */
export interface EndingStyle {
  /** Interior colour exists: closed shapes are filled. */
  filled: boolean;
}

/**
 * Size of a line ending for a stroke width. Matches the margin the editor reserves around lines
 * (`max(4w, 6)`), so endings stay inside the annotation rectangle.
 *
 * @param strokeWidth - Line width.
 * @returns Length of arrow heads and diameter of circles and squares.
 */
export function endingSize(strokeWidth: number): number {
  return Math.max(strokeWidth * 3, 5);
}

/**
 * Draws one line ending at `tip`. `direction` points from the line towards the tip, so arrows
 * point outwards and reverse arrows point back along the line.
 *
 * @param content - Builder with stroke and fill colours already set.
 * @param ending - PDF line ending name.
 * @param tip - Line end point.
 * @param direction - Unit vector along the line, pointing out of the line at this end.
 * @param size - Ending size from {@link endingSize}.
 * @param style - Fill behaviour.
 * @returns The points drawn, for bounding box calculation.
 */
export function drawLineEnding(
  content: ContentBuilder,
  ending: LineEnding,
  tip: Point,
  direction: Point,
  size: number,
  style: EndingStyle,
): Point[] {
  const normal = { x: -direction.y, y: direction.x };
  const at = (along: number, across: number): Point => ({
    x: tip.x + direction.x * along + normal.x * across,
    y: tip.y + direction.y * along + normal.y * across,
  });
  const half = size / 2;
  // Arrow wings spread 30 degrees from the line.
  const wing = size * Math.tan(Math.PI / 6);

  switch (ending) {
    case "None":
      return [];
    case "Square": {
      const corners = [at(-half, -half), at(half, -half), at(half, half), at(-half, half)];
      content.polyline(corners, true).paint(style.filled, true);
      return corners;
    }
    case "Circle":
      content.ellipse(tip.x - half, tip.y - half, size, size).paint(style.filled, true);
      return [at(-half, -half), at(half, half), at(-half, half), at(half, -half)];
    case "Diamond": {
      const corners = [at(-half, 0), at(0, -half), at(half, 0), at(0, half)];
      content.polyline(corners, true).paint(style.filled, true);
      return corners;
    }
    case "OpenArrow":
    case "ClosedArrow": {
      const points = [at(-size, wing), tip, at(-size, -wing)];
      const closed = ending === "ClosedArrow";
      content.polyline(points, closed).paint(closed && style.filled, true);
      return points;
    }
    case "ROpenArrow":
    case "RClosedArrow": {
      const points = [at(size, wing), tip, at(size, -wing)];
      const closed = ending === "RClosedArrow";
      content.polyline(points, closed).paint(closed && style.filled, true);
      return points;
    }
    case "Butt": {
      const points = [at(0, half), at(0, -half)];
      content.polyline(points, false).paint(false, true);
      return points;
    }
    case "Slash": {
      // A short stroke rotated 30 degrees clockwise from the perpendicular.
      const angle = Math.PI / 6;
      const dx = Math.sin(angle) * half;
      const dy = Math.cos(angle) * half;
      const points = [at(dx, dy), at(-dx, -dy)];
      content.polyline(points, false).paint(false, true);
      return points;
    }
  }
}
