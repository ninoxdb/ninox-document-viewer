import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowUpToLine,
  Bold,
  Italic,
  Lock,
  Trash2,
  Unlock,
} from "lucide-react";
import { computeBounds } from "../../lib/annotations/ops";
import { canEdit } from "../../lib/annotations/ownership";
import { bringToFront, deleteAnnotations, updateAnnotation } from "../../lib/model/mutations";
import type { Annotation, FontStyle, LineEnding } from "../../lib/model/types";
import { STYLED_TOOLS, type StyledTool, type Tool } from "../../lib/tools";
import { commitDelete, selectDoc } from "../../state/store";
import { useViewer, useViewerState } from "../context";
import { toolLabel } from "../toolLabel";
import { ColorPicker, Field, IconButton, Segmented, Slider } from "../ui/ui";

/** Every style property the panel can show. */
interface StyleValues {
  color?: string;
  fillColor?: string | null;
  opacity?: number;
  strokeWidth?: number;
  dash?: number[];
  font?: FontStyle;
  textColor?: string;
  align?: "left" | "center" | "right";
  lineStart?: LineEnding;
  lineEnd?: LineEnding;
}

const ENDINGS: LineEnding[] = [
  "None",
  "OpenArrow",
  "ClosedArrow",
  "Circle",
  "Square",
  "Diamond",
  "Butt",
  "Slash",
];

function stylesOf(a: Annotation): StyleValues {
  const base = { color: a.color, opacity: a.opacity };
  switch (a.type) {
    case "ink":
      return { ...base, strokeWidth: a.strokeWidth };
    case "line":
      return {
        ...base,
        strokeWidth: a.strokeWidth,
        dash: a.dash,
        lineStart: a.lineStart,
        lineEnd: a.lineEnd,
        fillColor: a.fillColor,
      };
    case "square":
    case "circle":
    case "polygon":
      return { ...base, strokeWidth: a.strokeWidth, dash: a.dash, fillColor: a.fillColor };
    case "polyline":
      return { ...base, strokeWidth: a.strokeWidth, dash: a.dash };
    case "freetext":
      return {
        ...base,
        strokeWidth: a.borderWidth,
        fillColor: a.fillColor,
        font: a.font,
        textColor: a.textColor,
        align: a.align,
      };
    case "stamp":
      // Check and cross marks (ink, not signatures) can be recoloured (AP4.2).
      return a.appearance.kind === "ink" && !a.isSignature ? base : { opacity: a.opacity };
    default:
      return base;
  }
}

/**
 * The properties every annotation has, with those whose values differ listed as mixed (AP1.4).
 * The first annotation's value is shown for a mixed property.
 */
function commonStyles(list: Annotation[]): { values: StyleValues; mixed: Set<string> } {
  const all = list.map((a) => stylesOf(a) as Record<string, unknown>);
  const values: Record<string, unknown> = { ...all[0] };
  const mixed = new Set<string>();
  for (const key of Object.keys(values)) {
    if (all.some((v) => !(key in v))) delete values[key];
    else if (all.some((v) => JSON.stringify(v[key]) !== JSON.stringify(values[key])))
      mixed.add(key);
  }
  return { values: values as StyleValues, mixed };
}

function toolStyleValues(tool: StyledTool, style: StyleValues): StyleValues {
  if (
    tool === "highlight" ||
    tool === "underline" ||
    tool === "strikeout" ||
    tool === "squiggly" ||
    tool === "note" ||
    tool === "insertText" ||
    tool === "replaceText" ||
    tool === "check" ||
    tool === "cross"
  ) {
    return { color: style.color, opacity: style.opacity };
  }
  if (tool === "freetext" || tool === "callout" || tool === "date")
    return { ...style, dash: undefined };
  if (tool === "pen" || tool === "marker" || tool === "highlighter") {
    return { color: style.color, opacity: style.opacity, strokeWidth: style.strokeWidth };
  }
  if (tool === "polyline" || tool === "line" || tool === "arrow") {
    return {
      color: style.color,
      opacity: style.opacity,
      strokeWidth: style.strokeWidth,
      dash: style.dash,
    };
  }
  return {
    color: style.color,
    opacity: style.opacity,
    strokeWidth: style.strokeWidth,
    dash: style.dash,
    fillColor: style.fillColor,
  };
}

function applyStyle(a: Annotation, patch: StyleValues): Annotation {
  const next = { ...a } as Annotation & Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (key === "strokeWidth" && a.type === "freetext") next.borderWidth = value;
    else if (key === "color" && a.type === "stamp" && a.appearance.kind === "ink")
      next.appearance = { ...a.appearance, color: value as string };
    else if (key in a || key === "fillColor") next[key] = value;
  }
  return {
    ...next,
    rect:
      a.type === "ink" || a.type === "line" || a.type === "polygon" || a.type === "polyline"
        ? computeBounds(next)
        : next.rect,
  };
}

function StyleEditor({
  values,
  onChange,
  mixed,
}: {
  values: StyleValues;
  onChange: (patch: StyleValues) => void;
  /** Properties whose values differ between the selected annotations. */
  mixed?: ReadonlySet<string>;
}) {
  const { t } = useViewer();
  const label = (key: keyof StyleValues, text: string) =>
    mixed?.has(key) ? `${text} (${t("mixed")})` : text;
  const dashKind =
    !values.dash || values.dash.length === 0 ? "solid" : values.dash[0] > 2 ? "dashed" : "dotted";
  return (
    <div className="ndv-style-editor">
      {values.color !== undefined && (
        <Field label={label("color", values.font ? t("borderColor") : t("color"))}>
          <ColorPicker
            label={t("color")}
            value={values.color}
            onChange={(c) => c && onChange({ color: c })}
          />
        </Field>
      )}
      {values.fillColor !== undefined && (
        <Field label={label("fillColor", t("fill"))}>
          <ColorPicker
            label={t("fill")}
            value={values.fillColor}
            allowNone
            noneLabel={t("noFill")}
            onChange={(c) => onChange({ fillColor: c })}
          />
        </Field>
      )}
      {values.textColor !== undefined && (
        <Field label={label("textColor", t("textColor"))}>
          <ColorPicker
            label={t("textColor")}
            value={values.textColor}
            onChange={(c) => c && onChange({ textColor: c })}
          />
        </Field>
      )}
      {values.opacity !== undefined && (
        <Slider
          label={label("opacity", t("opacity"))}
          value={Math.round(values.opacity * 100)}
          min={10}
          max={100}
          step={5}
          format={(v) => `${v} %`}
          onChange={(v) => onChange({ opacity: v / 100 })}
        />
      )}
      {values.strokeWidth !== undefined && (
        <Slider
          label={label("strokeWidth", t("strokeWidth"))}
          value={values.strokeWidth}
          min={values.font ? 0 : 0.5}
          max={values.font ? 6 : 24}
          step={0.5}
          format={(v) => `${v} pt`}
          onChange={(v) => onChange({ strokeWidth: v })}
        />
      )}
      {values.dash !== undefined && (
        <Segmented
          label={label("dash", t("lineStyle"))}
          value={dashKind}
          options={[
            { value: "solid", label: t("solid") },
            { value: "dashed", label: t("dashed") },
            { value: "dotted", label: t("dotted") },
          ]}
          onChange={(v) =>
            onChange({ dash: v === "solid" ? [] : v === "dashed" ? [6, 4] : [1.5, 3] })
          }
        />
      )}
      {values.lineStart !== undefined && (
        <div className="ndv-field-row">
          <Field label={label("lineStart", t("lineStart"))}>
            <select
              value={values.lineStart}
              onChange={(e) => onChange({ lineStart: e.target.value as LineEnding })}
            >
              {ENDINGS.map((e) => (
                <option key={e}>{e}</option>
              ))}
            </select>
          </Field>
          <Field label={label("lineEnd", t("lineEnd"))}>
            <select
              value={values.lineEnd}
              onChange={(e) => onChange({ lineEnd: e.target.value as LineEnding })}
            >
              {ENDINGS.map((e) => (
                <option key={e}>{e}</option>
              ))}
            </select>
          </Field>
        </div>
      )}
      {values.font && (
        <>
          <div className="ndv-field-row">
            <Field label={label("font", t("font"))}>
              <select
                value={values.font.family}
                onChange={(e) =>
                  onChange({
                    font: { ...values.font!, family: e.target.value as FontStyle["family"] },
                  })
                }
              >
                <option value="Helvetica">Sans (Helvetica)</option>
                <option value="Times">Serif (Times)</option>
                <option value="Courier">Mono (Courier)</option>
              </select>
            </Field>
            <Field label={t("fontSize")}>
              <input
                type="number"
                min={4}
                max={200}
                value={values.font.size}
                onChange={(e) => {
                  const size = Number(e.target.value);
                  if (size >= 4 && size <= 200) onChange({ font: { ...values.font!, size } });
                }}
              />
            </Field>
          </div>
          <div className="ndv-field-row">
            <IconButton
              label={t("bold")}
              icon={<Bold size={16} />}
              pressed={values.font.bold}
              onClick={() => onChange({ font: { ...values.font!, bold: !values.font!.bold } })}
            />
            <IconButton
              label={t("italic")}
              icon={<Italic size={16} />}
              pressed={values.font.italic}
              onClick={() => onChange({ font: { ...values.font!, italic: !values.font!.italic } })}
            />
            {values.align && (
              <Segmented
                label={t("align")}
                value={values.align}
                options={[
                  { value: "left", label: t("alignLeft"), icon: <AlignLeft size={16} /> },
                  { value: "center", label: t("alignCenter"), icon: <AlignCenter size={16} /> },
                  { value: "right", label: t("alignRight"), icon: <AlignRight size={16} /> },
                ]}
                onChange={(align) => onChange({ align })}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}

const isStyledTool = (tool: Tool): tool is StyledTool =>
  (STYLED_TOOLS as readonly string[]).includes(tool);

/** Properties of the selected annotations, or of the active tool's next annotation. */
export function StylePanel() {
  const { store, t, locale, readOnly } = useViewer();
  const doc = useViewerState(selectDoc);
  const selection = useViewerState((s) => s.selection);
  const tool = useViewerState((s) => s.tool);
  const toolStyles = useViewerState((s) => s.settings.toolStyles);
  const identity = useViewerState((s) => s.identity);
  const state = store.getState;
  const selected =
    selection?.kind === "annotation"
      ? (doc?.annotations.filter((a) => selection.ids.includes(a.id)) ?? [])
      : [];

  if (selected.length > 0) {
    const first = selected[0];
    const locked = selected.every((a) => a.locked);
    const editable = selected.filter((a) => canEdit(a, identity));
    const update = (patch: StyleValues) => {
      const now = new Date().toISOString();
      state().commit((d) =>
        editable.reduce(
          (acc, a) => updateAnnotation(acc, a.id, (x) => applyStyle(x, patch), now),
          d,
        ),
      );
    };
    return (
      <div className="ndv-style-panel">
        <p className="ndv-panel-subtitle">
          {selected.length === 1
            ? first.subject || first.type
            : t("annotationCount", { count: selected.length })}
        </p>
        <p className="ndv-meta">
          {first.author && `${t("author")}: ${first.author} · `}
          {t("created")}: {new Date(first.createdAt).toLocaleString(locale)}
        </p>
        {editable.length > 0 && <StyleEditor {...commonStyles(editable)} onChange={update} />}
        <div className="ndv-panel-actions">
          {!readOnly && (
            <IconButton
              label={locked ? t("unlock2") : t("lock")}
              text={locked ? t("unlock2") : t("lock")}
              icon={locked ? <Unlock size={16} /> : <Lock size={16} />}
              onClick={() => {
                const now = new Date().toISOString();
                state().commit((d) =>
                  selected.reduce(
                    (acc, a) =>
                      updateAnnotation(acc, a.id, (x) => ({ ...x, locked: !locked }), now),
                    d,
                  ),
                );
              }}
            />
          )}
          <IconButton
            label={t("bringToFront")}
            icon={<ArrowUpToLine size={16} />}
            onClick={() =>
              // In document order, so the selected annotations keep their order among themselves.
              state().commit((d) =>
                d.annotations
                  .filter((a) => selection?.ids.includes(a.id))
                  .reduce((acc, a) => bringToFront(acc, a.id), d),
              )
            }
          />
          <IconButton
            label={t("delete")}
            icon={<Trash2 size={16} />}
            disabled={editable.length === 0}
            onClick={() => {
              void commitDelete(
                store,
                (d) =>
                  deleteAnnotations(
                    d,
                    editable.map((a) => a.id),
                  ),
                editable.length === 1
                  ? t("annotationDeleted")
                  : t("annotationsDeleted", { count: editable.length }),
              );
              state().select(null);
            }}
          />
        </div>
      </div>
    );
  }

  if (isStyledTool(tool)) {
    return (
      <div className="ndv-style-panel">
        <p className="ndv-panel-subtitle">{t(toolLabel(tool))}</p>
        <StyleEditor
          values={toolStyleValues(tool, toolStyles[tool])}
          onChange={(patch) => state().setToolStyle(tool, patch)}
        />
      </div>
    );
  }
  return <p className="ndv-empty">{t("noSelection")}</p>;
}
