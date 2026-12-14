import { memo } from "react";
import { cssFont, FONT_STACKS, measureText } from "./fonts";
import {
  lineEndingPath,
  quadLine,
  quadPath,
  smoothPath,
  squigglyPath,
  toQuads,
  wrapText,
} from "../../lib/annotations/paths";
import { leaderPoints } from "../../lib/annotations/ops";
import { layoutSigningLine, type SigningLineLayout } from "../../lib/annotations/signingLine";
import type {
  Annotation,
  CaretAnnotation,
  FreeTextAnnotation,
  NoteAnnotation,
  StampAnnotation,
} from "../../lib/model/types";

const dashArray = (dash: number[]) => (dash.length > 0 ? dash.join(" ") : undefined);

/** Moves into a top-down coordinate system with origin at the top-left of the rect. */
function topDown(a: Annotation) {
  return `translate(${a.rect[0]} ${a.rect[3]}) scale(1 -1)`;
}

function FreeText({ a }: { a: FreeTextAnnotation }) {
  const width = a.rect[2] - a.rect[0];
  const height = a.rect[3] - a.rect[1];
  const padding = 4 + a.borderWidth;
  const lines = wrapText(a.text, Math.max(1, width - padding * 2), (s) => measureText(s, a.font));
  const lineHeight = a.font.size * 1.2;
  const anchor = a.align === "center" ? "middle" : a.align === "right" ? "end" : "start";
  const x = a.align === "center" ? width / 2 : a.align === "right" ? width - padding : padding;
  return (
    <g transform={topDown(a)}>
      <rect
        x={a.borderWidth / 2}
        y={a.borderWidth / 2}
        width={Math.max(0, width - a.borderWidth)}
        height={Math.max(0, height - a.borderWidth)}
        fill={a.fillColor ?? "transparent"}
        stroke={a.borderWidth > 0 ? a.color : "none"}
        strokeWidth={a.borderWidth}
      />
      <text
        fill={a.textColor}
        style={{ font: cssFont(a.font), whiteSpace: "pre" }}
        textAnchor={anchor}
      >
        {lines.map((line, i) => (
          <tspan key={i} x={x} y={padding + a.font.size * 0.95 + i * lineHeight}>
            {line || " "}
          </tspan>
        ))}
      </text>
    </g>
  );
}

/** A callout's leader line with its line ending at the tip. */
function Leader({ a }: { a: FreeTextAnnotation }) {
  if (!a.callout) return null;
  const points = leaderPoints(a.callout);
  const width = Math.max(a.borderWidth, 1);
  const head = lineEndingPath(a.callout.lineEnd, points[0], points[1], width);
  return (
    <g stroke={a.color} strokeWidth={width} fill="none" strokeLinejoin="round">
      <polyline points={points.map((p) => `${p.x},${p.y}`).join(" ")} />
      {head.d && <path d={head.d} fill={head.closed ? a.color : "none"} />}
    </g>
  );
}

/** Caret glyph (^) at the bottom of its rect, plus the strike-out of a replace mark. */
function Caret({ a }: { a: CaretAnnotation }) {
  const [l, t, r, b] = a.rd;
  const [x1, y1, x2, y2] = [a.rect[0] + l, a.rect[1] + b, a.rect[2] - r, a.rect[3] - t];
  const mid = (x1 + x2) / 2;
  return (
    <>
      <polygon
        points={`${x1},${y1} ${mid},${y2} ${x2},${y1} ${mid},${y1 + (y2 - y1) * 0.4}`}
        fill={a.color}
      />
      {a.replaced &&
        toQuads(a.replaced.quadPoints).map((q, i) => {
          const [p1, p2] = quadLine(q, 0.45);
          const height = Math.hypot(q.tl.x - q.bl.x, q.tl.y - q.bl.y);
          return (
            <line
              key={i}
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              stroke={a.color}
              strokeWidth={Math.max(0.8, height * 0.07)}
            />
          );
        })}
    </>
  );
}

function Note({ a }: { a: NoteAnnotation }) {
  const size = Math.min(a.rect[2] - a.rect[0], a.rect[3] - a.rect[1]);
  const k = size / 24;
  return (
    <g transform={`${topDown(a)} scale(${k})`}>
      <path
        d="M3 3h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-9l-5 4v-4H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"
        fill={a.color}
        stroke="#00000080"
        strokeWidth={1}
      />
      <path d="M6 8h12M6 12h8" stroke="#00000099" strokeWidth={1.4} strokeLinecap="round" />
    </g>
  );
}

/** A signature's signing line at the bottom of its box (SL4), laid out like `stamp.ts` does it. */
function SigningLineText({
  line,
  width,
  bottom,
  color,
}: {
  line: SigningLineLayout;
  width: number;
  bottom: number;
  color: string;
}) {
  const leading = line.height / line.lines.length;
  return (
    <text
      fill={color}
      fontSize={line.size}
      fontFamily={FONT_STACKS.Helvetica}
      textAnchor="middle"
      style={{ whiteSpace: "pre" }}
    >
      {line.lines.map((text, i) => (
        <tspan
          key={i}
          x={width / 2}
          y={bottom - line.height + (i + 1) * leading - line.size * 0.25}
        >
          {text}
        </tspan>
      ))}
    </text>
  );
}

function Stamp({ a }: { a: StampAnnotation }) {
  const width = a.rect[2] - a.rect[0];
  const full = a.rect[3] - a.rect[1];
  const ap = a.appearance;
  // shortcut: measured with the browser's Helvetica stack while the PDF uses the bundled Noto Sans, so the 5/4 pt choice
  // or the wrap can differ near the limit; measure with the embedded font's metrics if that shows.
  const line =
    a.signingLine === undefined
      ? undefined
      : layoutSigningLine(a.signingLine, width, (s, size) =>
          measureText(s, { family: "Helvetica", size, bold: false, italic: false }),
        );
  // The appearance takes the box above the signing line.
  const height = Math.max(0, full - (line?.height ?? 0));
  const signing = line && (
    <SigningLineText
      line={line}
      width={width}
      bottom={full}
      color={ap.kind === "image" ? "#000000" : ap.color}
    />
  );
  const rotate = a.rotation ? ` rotate(${a.rotation} ${width / 2} ${full / 2})` : "";
  if (ap.kind === "image") {
    return (
      <g transform={topDown(a) + rotate}>
        <image href={ap.dataUrl} width={width} height={height} preserveAspectRatio="none" />
        {signing}
      </g>
    );
  }
  if (ap.kind === "ink") {
    return (
      <g transform={topDown(a) + rotate}>
        {signing}
        {ap.strokes.map((stroke, i) => (
          <path
            key={i}
            d={smoothPath(stroke.map((p) => ({ x: p.x * width, y: p.y * height })))}
            fill="none"
            stroke={ap.color}
            strokeWidth={ap.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>
    );
  }
  const border = Math.max(1.5, height * 0.06);
  const labelSize = ap.subLabel ? height * 0.42 : height * 0.55;
  // Shrink the second line to the box width, as `stamp.ts` does in the PDF.
  const maxWidth = Math.max(width - 2 * (border + height * 0.12), 1);
  const subUnit = ap.subLabel
    ? measureText(ap.subLabel, { family: "Helvetica", size: 1, bold: false, italic: false })
    : 0;
  const subSize = subUnit > 0 ? Math.min(height * 0.2, maxWidth / subUnit) : height * 0.2;
  return (
    <g transform={topDown(a) + rotate}>
      <rect
        x={border / 2}
        y={border / 2}
        width={width - border}
        height={height - border}
        rx={height * 0.18}
        fill={`${ap.color}14`}
        stroke={ap.color}
        strokeWidth={border}
      />
      <text
        x={width / 2}
        y={ap.subLabel ? height * 0.5 : height * 0.5 + labelSize * 0.36}
        textAnchor="middle"
        fill={ap.color}
        style={{ font: `bold ${labelSize}px ${FONT_STACKS.Helvetica}` }}
        textLength={Math.min(width * 0.86, ap.label.length * labelSize * 0.75)}
        lengthAdjust="spacingAndGlyphs"
      >
        {ap.label}
      </text>
      {ap.subLabel && (
        <text
          x={width / 2}
          y={height * 0.8}
          textAnchor="middle"
          fill={ap.color}
          style={{ font: `${subSize}px ${FONT_STACKS.Helvetica}` }}
        >
          {ap.subLabel}
        </text>
      )}
      {signing}
    </g>
  );
}

/**
 * Draws one annotation in PDF user space. Must be placed inside an SVG group
 * that maps PDF user space to the page box (y flipped).
 *
 * @param props.annotation - Annotation to draw.
 * @returns SVG elements.
 */
export const AnnotationShape = memo(function AnnotationShape({
  annotation: a,
}: {
  annotation: Annotation;
}) {
  const common = { opacity: a.opacity, "data-annotation-id": a.id };
  switch (a.type) {
    case "highlight":
      return (
        <g {...common}>
          {toQuads(a.quadPoints).map((q, i) => (
            <path key={i} d={quadPath(q)} fill={a.color} />
          ))}
        </g>
      );
    case "underline":
    case "strikeout":
      return (
        <g {...common}>
          {toQuads(a.quadPoints).map((q, i) => {
            const height = Math.hypot(q.tl.x - q.bl.x, q.tl.y - q.bl.y);
            const [p1, p2] = quadLine(q, a.type === "underline" ? 0.07 : 0.45);
            return (
              <line
                key={i}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={a.color}
                strokeWidth={Math.max(0.8, height * 0.07)}
              />
            );
          })}
        </g>
      );
    case "squiggly":
      return (
        <g {...common}>
          {toQuads(a.quadPoints).map((q, i) => (
            <path
              key={i}
              d={squigglyPath(q)}
              fill="none"
              stroke={a.color}
              strokeWidth={Math.max(0.8, Math.hypot(q.tl.x - q.bl.x, q.tl.y - q.bl.y) * 0.06)}
            />
          ))}
        </g>
      );
    case "ink":
      return (
        <g {...common}>
          {a.strokes.map((s, i) => (
            <path
              key={i}
              d={smoothPath(s)}
              fill="none"
              stroke={a.color}
              strokeWidth={a.strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </g>
      );
    case "line": {
      const head = lineEndingPath(a.lineEnd, a.end, a.start, a.strokeWidth);
      const tail = lineEndingPath(a.lineStart, a.start, a.end, a.strokeWidth);
      return (
        <g {...common} stroke={a.color} strokeWidth={a.strokeWidth} strokeLinecap="round">
          <line
            x1={a.start.x}
            y1={a.start.y}
            x2={a.end.x}
            y2={a.end.y}
            strokeDasharray={dashArray(a.dash)}
          />
          {[head, tail].map(
            (e, i) =>
              e.d && (
                <path
                  key={i}
                  d={e.d}
                  fill={e.closed ? (a.fillColor ?? a.color) : "none"}
                  strokeLinejoin="round"
                />
              ),
          )}
        </g>
      );
    }
    case "square":
    case "circle": {
      const inset = a.strokeWidth / 2;
      const w = Math.max(0, a.rect[2] - a.rect[0] - a.strokeWidth);
      const h = Math.max(0, a.rect[3] - a.rect[1] - a.strokeWidth);
      const shared = {
        fill: a.fillColor ?? "none",
        stroke: a.strokeWidth > 0 ? a.color : "none",
        strokeWidth: a.strokeWidth,
        strokeDasharray: dashArray(a.dash),
      };
      return (
        <g {...common}>
          {a.type === "square" ? (
            <rect x={a.rect[0] + inset} y={a.rect[1] + inset} width={w} height={h} {...shared} />
          ) : (
            <ellipse
              cx={(a.rect[0] + a.rect[2]) / 2}
              cy={(a.rect[1] + a.rect[3]) / 2}
              rx={w / 2}
              ry={h / 2}
              {...shared}
            />
          )}
        </g>
      );
    }
    case "polygon":
    case "polyline": {
      const points = a.vertices.map((p) => `${p.x},${p.y}`).join(" ");
      const shared = {
        points,
        stroke: a.color,
        strokeWidth: a.strokeWidth,
        strokeDasharray: dashArray(a.dash),
        strokeLinejoin: "round" as const,
        strokeLinecap: "round" as const,
      };
      return (
        <g {...common}>
          {a.type === "polygon" ? (
            <polygon {...shared} fill={a.fillColor ?? "none"} />
          ) : (
            <polyline {...shared} fill="none" />
          )}
        </g>
      );
    }
    case "freetext":
      return (
        <g {...common}>
          <Leader a={a} />
          <FreeText a={a} />
        </g>
      );
    case "note":
      return (
        <g {...common}>
          <Note a={a} />
        </g>
      );
    case "stamp":
      return (
        <g {...common}>
          <Stamp a={a} />
        </g>
      );
    case "caret":
      return (
        <g {...common}>
          <Caret a={a} />
        </g>
      );
  }
});
