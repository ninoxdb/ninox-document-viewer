import { ChevronDown } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { pdfRectToPageSpace, rectsIntersect } from "../../lib/geometry";
import { moveWidgets, resizeWidget, selectionUnits } from "../../lib/model/formDesign";
import { setFormValue } from "../../lib/model/mutations";
import type {
  DocumentModel,
  FieldValue,
  FormWidget,
  PageRef,
  PdfRect,
} from "../../lib/model/types";
import { selectDoc } from "../../state/store";
import { useViewer, useViewerState } from "../context";

type WidgetGesture = {
  original: DocumentModel;
  /** Moved units (a caption moves with its box), or the one resized widget. */
  ids: string[];
  widget: FormWidget;
  mode: "move" | "resize";
  startX: number;
  startY: number;
  moved: boolean;
  /** A plain click on a member of a multi-selection selects only it, unless it turns into a drag. */
  collapseTo: string | null;
};

/** Interactive form fields of a page: fillable inputs, or movable boxes in design mode. */
export function FormLayer({ page, scale }: { page: PageRef; scale: number }) {
  const { store, t } = useViewer();
  const doc = useViewerState(selectDoc);
  const design = useViewerState((s) => s.formDesign);
  const selection = useViewerState((s) => s.selection);
  const gesture = useRef<WidgetGesture | null>(null);
  if (!doc) return null;
  const widgets = doc.fields.filter((w) => w.pageId === page.id);
  if (widgets.length === 0) return null;
  const selectedIds = selection?.kind === "widget" ? selection.ids : [];
  const units = selectionUnits(doc.fields, selectedIds);

  const setValue = (name: string, value: FieldValue) =>
    store.getState().commit((d) => setFormValue(d, name, value));

  const onDesignPointerDown = (
    e: React.PointerEvent,
    widget: FormWidget,
    mode: "move" | "resize",
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const s = store.getState();
    const original = selectDoc(s);
    if (!original) return;
    const box = e.currentTarget as HTMLElement;
    // preventDefault keeps the native focus away; keys (Delete, arrows) then reach the viewer.
    box.focus({ preventScroll: true });
    const [unit] = selectionUnits(original.fields, [widget.id]);
    const current = selectionUnits(
      original.fields,
      s.selection?.kind === "widget" ? s.selection.ids : [],
    );
    const member = current.includes(unit);
    // Not when pressing on a selected field: opening the panel mid-drag would re-fit the zoom.
    if (!member) s.openRightTab("form");
    // FD6: Shift adds or removes a field, Ctrl/Cmd toggles; both do the same here.
    if (mode === "move" && (e.shiftKey || e.ctrlKey || e.metaKey)) {
      const ids = member ? current.filter((id) => id !== unit) : [...current, unit];
      s.select(ids.length > 0 ? { kind: "widget", ids } : null);
      return;
    }
    const ids = mode === "move" && member ? current : [unit];
    if (!member || mode === "resize") s.select({ kind: "widget", ids });
    box.setPointerCapture(e.pointerId);
    gesture.current = {
      original,
      ids: mode === "resize" ? [widget.id] : ids,
      widget,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      collapseTo: member && ids.length > 1 ? unit : null,
    };
  };

  const onDesignPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    const s = store.getState();
    const dx = (e.clientX - g.startX) / scale;
    const dy = (e.clientY - g.startY) / scale;
    if (dx === 0 && dy === 0) return;
    g.moved = true;
    // Pointer deltas are in rotated screen space; map them back to unrotated page space.
    const rotation = (page.baseRotation + page.rotation) % 360;
    const [ux, uy] =
      rotation === 90
        ? [dy, -dx]
        : rotation === 180
          ? [-dx, -dy]
          : rotation === 270
            ? [-dy, dx]
            : [dx, dy];
    if (g.mode === "move") {
      s.preview(moveWidgets(g.original, g.ids, ux, -uy));
      return;
    }
    const [x1, y1, x2, y2] = g.widget.rect;
    const rect: PdfRect = [x1, Math.min(y2 - 8, y1 - uy), Math.max(x1 + 8, x2 + ux), y2];
    s.preview(resizeWidget(g.original, g.widget.id, rect));
  };

  const onDesignPointerUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.moved) store.getState().commitPreview(g.original);
    else if (g.collapseTo) store.getState().select({ kind: "widget", ids: [g.collapseTo] });
  };

  return (
    <div className="nxdv-form-layer" data-design={design || undefined}>
      {widgets.map((w) => {
        const box = pdfRectToPageSpace(page, scale, w.rect);
        const style: React.CSSProperties = {
          left: box.left,
          top: box.top,
          width: box.width,
          height: box.height,
          fontSize: Math.max(
            6,
            (w.fontSize || Math.min(12, (w.rect[3] - w.rect[1]) * 0.7)) * scale,
          ),
          color: w.textColor,
          background: w.backgroundColor ?? undefined,
          borderColor: w.borderColor ?? "transparent",
        };
        if (design) {
          const selected =
            units.includes(w.id) || (w.captionOf !== undefined && units.includes(w.captionOf));
          return (
            <div
              key={w.id}
              className="nxdv-widget nxdv-widget-design"
              data-selected={selected || undefined}
              data-type={w.type}
              style={style}
              // FD2: name and, if any, the tooltip text.
              data-tooltip={w.tooltip ? `${w.name} · ${w.tooltip}` : w.name}
              // Selectable from the keyboard and announced as a control, like the fields list.
              role="button"
              tabIndex={0}
              // C6: a label or caption is announced by its text.
              aria-label={(w.type === "label" && w.text) || w.name}
              aria-pressed={selected}
              onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                store
                  .getState()
                  .select({ kind: "widget", ids: selectionUnits(doc.fields, [w.id]) });
                store.getState().openRightTab("form");
              }}
              onPointerDown={(e) => onDesignPointerDown(e, w, "move")}
              onPointerMove={onDesignPointerMove}
              onPointerUp={onDesignPointerUp}
            >
              <span className="nxdv-widget-label">{w.type === "label" ? w.text : w.name}</span>
              {selected && units.length === 1 && (
                <span
                  className="nxdv-widget-resize"
                  data-handle="se"
                  onPointerDown={(e) => onDesignPointerDown(e, w, "resize")}
                  onPointerMove={onDesignPointerMove}
                  onPointerUp={onDesignPointerUp}
                />
              )}
            </div>
          );
        }
        if (w.type === "label") {
          // FD3: fixed text, not focusable, not editable, not a tab stop.
          return (
            <div key={w.id} className="nxdv-label-field" style={style}>
              {w.text}
            </div>
          );
        }
        const signed =
          w.type === "signature" &&
          doc.annotations.some(
            (a) =>
              a.type === "stamp" &&
              a.isSignature &&
              a.pageId === w.pageId &&
              rectsIntersect(a.rect, w.rect),
          );
        if (signed) return null;
        return (
          <FieldInput
            key={w.id}
            widget={w}
            caption={doc.fields.find((f) => f.captionOf === w.id)?.text}
            style={style}
            value={doc.formValues[w.name]}
            onChange={(v) => setValue(w.name, v)}
            onSign={() => {
              store.setState({ dialog: "signature", pending: null, signFieldId: w.id });
            }}
            signLabel={t("clickToSign")}
          />
        );
      })}
    </div>
  );
}

function FieldInput({
  widget: w,
  caption,
  style,
  value,
  onChange: change,
  onSign,
  signLabel,
}: {
  widget: FormWidget;
  /** Text of the linked caption of a check box or radio button. */
  caption: string | undefined;
  style: React.CSSProperties;
  value: FieldValue | undefined;
  onChange: (value: FieldValue) => void;
  onSign: () => void;
  signLabel: string;
}) {
  const viewerReadOnly = useViewerState((s) => s.readOnly);
  // C2: not `disabled`, which would swallow the pointer events the tooltip needs.
  const locked = w.readOnly || viewerReadOnly;
  const onChange = locked ? () => undefined : change;
  const common = {
    className: "nxdv-widget",
    style,
    required: w.required,
    "aria-disabled": locked || undefined,
    // C6: tooltip, else the caption a check box or radio button has, else the name.
    "aria-label": w.tooltip || caption || w.name,
    // FD2: the viewer's tooltip, on hover and keyboard focus.
    "data-tooltip": w.tooltip || w.name,
    "data-type": w.type,
  };
  switch (w.type) {
    case "text":
      return w.multiline ? (
        <textarea
          {...common}
          readOnly={locked}
          value={typeof value === "string" ? value : ""}
          maxLength={w.maxLength ?? undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          {...common}
          readOnly={locked}
          type="text"
          value={typeof value === "string" ? value : ""}
          maxLength={w.maxLength ?? undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "checkbox":
      return (
        <input
          {...common}
          type="checkbox"
          checked={value === true || value === w.exportValue}
          onChange={(e) => onChange(e.target.checked)}
        />
      );
    case "radio":
      return (
        <input
          {...common}
          type="radio"
          name={`nxdv-${w.name}`}
          checked={value === w.exportValue}
          onChange={() => onChange(w.exportValue)}
        />
      );
    case "combobox":
      return w.editable ? (
        <EditableCombo
          common={common}
          options={w.options}
          locked={locked}
          value={typeof value === "string" ? value : ""}
          onChange={onChange}
        />
      ) : (
        <select
          {...common}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="" />
          {w.options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      );
    case "listbox": {
      const selected = Array.isArray(value)
        ? value
        : typeof value === "string" && value
          ? [value]
          : [];
      return (
        <select
          {...common}
          multiple
          value={selected}
          onChange={(e) => {
            const values = Array.from(e.target.selectedOptions, (o) => o.value);
            onChange(w.multiSelect ? values : values.slice(-1));
          }}
        >
          {w.options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      );
    }
    case "signature":
      return (
        <button
          {...common}
          type="button"
          className="nxdv-widget nxdv-sign-field"
          onClick={locked ? undefined : onSign}
        >
          ✍ {signLabel}
        </button>
      );
    case "label":
      return null;
  }
}

/**
 * Editable combo box: a text input plus an own option list that always shows every option (a
 * `<datalist>` only suggests the ones matching the value). It opens below the field, above when
 * the page has no room below, else on the roomier side with its own scrolling (L2-6).
 */
function EditableCombo({
  common,
  options,
  locked,
  value,
  onChange,
}: {
  common: { style: React.CSSProperties } & React.InputHTMLAttributes<HTMLInputElement>;
  options: string[];
  locked: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useViewer();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<{ above: boolean; maxHeight?: number }>({ above: false });
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const { left, top, width, height, ...look } = common.style;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  // `.nxdv-page` clips (overflow: hidden): choose the side that fits the whole list. offset*
  // values are in the form layer's own (unrotated) axes, so this holds on rotated pages.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const layer = root?.offsetParent as HTMLElement | null | undefined;
    if (!open || !root || !layer || !listRef.current) return;
    // Natural height (no max height yet, border-box) against the room minus the list's 2px margin.
    const needed = listRef.current.offsetHeight;
    const below = layer.offsetHeight - root.offsetTop - root.offsetHeight - 4;
    const above = root.offsetTop - 4;
    if (needed <= below) setPlace({ above: false });
    else if (needed <= above) setPlace({ above: true });
    else setPlace({ above: above > below, maxHeight: Math.max(above, below) });
  }, [open]);

  const show = () => {
    if (locked) return;
    setActive(Math.max(0, options.indexOf(value)));
    setPlace({ above: false });
    setOpen(true);
    // Arrow keys, Enter and Escape are handled by the input.
    rootRef.current?.querySelector("input")?.focus();
  };
  const choose = (option: string) => {
    onChange(option);
    setOpen(false);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => Math.min(options.length - 1, Math.max(0, i + step)));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (options[active] !== undefined) choose(options[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div
      ref={rootRef}
      className="nxdv-combo"
      style={{ left, top, width, height }}
      // Tab out; a click (relatedTarget null on non-focusable spots) is the pointerdown listener's.
      onBlur={(e) => {
        if (e.relatedTarget && !rootRef.current?.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <input
        {...common}
        style={{ ...look, left: 0, top: 0, width: "100%", height: "100%" }}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        readOnly={locked}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <button
        type="button"
        className="nxdv-combo-toggle"
        aria-label={t("showOptions")}
        tabIndex={-1}
        disabled={locked}
        // Keeps the focus in the input.
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (open ? setOpen(false) : show())}
      >
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="nxdv-combo-list"
          data-above={place.above || undefined}
          style={{ maxHeight: place.maxHeight }}
        >
          {options.map((o, i) => (
            <li
              key={o}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o === value}
              data-active={i === active || undefined}
              // Keeps the focus in the input.
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(o)}
            >
              {o}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
