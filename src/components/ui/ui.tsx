import {
  cloneElement,
  Fragment,
  isValidElement,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Copy } from "lucide-react";
import { ViewerContext } from "../context";

/** The first 12 characters of a SHA-256 and a button that copies the full hash (sign-record SH5). */
export function ShortHash({ hash, copyLabel }: { hash: string; copyLabel: string }) {
  return (
    <span className="ndv-hash">
      <code>{hash.slice(0, 12)}</code>
      <IconButton
        label={copyLabel}
        icon={<Copy size={14} />}
        onClick={() => void navigator.clipboard?.writeText(hash).catch(() => undefined)}
      />
    </span>
  );
}

/** Square button with an icon and an accessible label, shown as tooltip unless it is the visible text. */
export function IconButton({
  label,
  icon,
  onClick,
  pressed,
  disabled,
  className,
  text,
  shortcut,
  disabledReason,
}: {
  label: string;
  icon: ReactNode;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  pressed?: boolean;
  disabled?: boolean;
  className?: string;
  /** Visible text next to the icon. */
  text?: string;
  shortcut?: string;
  /** Disables the button and shows this as its tooltip. */
  disabledReason?: string;
}) {
  return (
    <button
      type="button"
      className={`ndv-btn${text ? " ndv-btn-text" : ""}${className ? ` ${className}` : ""}`}
      aria-label={text ? undefined : label}
      aria-pressed={pressed}
      data-tooltip={disabledReason ?? (text === label && !shortcut ? undefined : label)}
      data-tooltip-shortcut={shortcut}
      disabled={disabled || disabledReason !== undefined}
      onClick={onClick}
    >
      {icon}
      {text && <span>{text}</span>}
    </button>
  );
}

/** One entry of a {@link MenuButton}. */
export interface MenuItem {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  shortcut?: string;
  /** Draws a divider above the entry. */
  separated?: boolean;
  /** Disables the entry; shown as its tooltip. */
  disabledReason?: string;
  /** Makes the entry a radio item of the menu; true marks the chosen one. */
  checked?: boolean;
}

const menuEntries = (root: HTMLElement | null): HTMLElement[] =>
  Array.from(
    root?.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]') ?? [],
  );

/**
 * Icon button that opens a dropdown menu (WAI-ARIA menu button pattern): arrow keys, Home and End
 * move between entries, Esc closes and returns focus to the button, clicking outside closes.
 */
export function MenuButton({
  label,
  icon,
  items,
  className,
  text,
  chevron,
  align,
}: {
  label: string;
  icon: ReactNode;
  items: MenuItem[];
  className?: string;
  /** Visible text next to the icon (the button keeps `label` as its accessible name). */
  text?: string;
  /** Marker after the text that shows the button opens a list. */
  chevron?: ReactNode;
  /** `end` opens the menu towards the left, for a button at the right edge. */
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState<"first" | "last" | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const entries = () => menuEntries(rootRef.current);
  const close = (refocus: boolean) => {
    setOpen(null);
    if (refocus) rootRef.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const all = menuEntries(rootRef.current);
    (open === "first" ? all[0] : all[all.length - 1])?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    const all = entries();
    const index = all.indexOf(document.activeElement as HTMLElement);
    const target =
      e.key === "ArrowDown"
        ? all[(index + 1) % all.length]
        : e.key === "ArrowUp"
          ? all[(index - 1 + all.length) % all.length]
          : e.key === "Home"
            ? all[0]
            : e.key === "End"
              ? all[all.length - 1]
              : null;
    if (target) {
      e.preventDefault();
      target.focus();
    } else if (e.key === "Escape") {
      // Keeps the viewer's own Esc handling (deselect, close search) from running as well.
      e.stopPropagation();
      close(true);
    } else if (e.key === "Tab") setOpen(null);
  };

  return (
    <div ref={rootRef} className={`ndv-menu-button${className ? ` ${className}` : ""}`}>
      <button
        type="button"
        className={`ndv-btn${text ? " ndv-btn-text" : ""}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        aria-controls={open ? menuId : undefined}
        data-tooltip={label}
        onClick={() => setOpen(open ? null : "first")}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(e.key === "ArrowDown" ? "first" : "last");
          }
        }}
      >
        {icon}
        {text && <span>{text}</span>}
        {chevron}
      </button>
      {open && (
        <div
          id={menuId}
          className={`ndv-menu${align === "end" ? " ndv-menu-end" : ""}`}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
        >
          {items.map((item) => (
            <Fragment key={item.label}>
              {item.separated && <div className="ndv-menu-separator" role="separator" />}
              <button
                type="button"
                role={item.checked === undefined ? "menuitem" : "menuitemradio"}
                aria-checked={item.checked}
                tabIndex={-1}
                className="ndv-menu-item"
                disabled={!!item.disabledReason}
                data-tooltip={item.disabledReason}
                onClick={() => {
                  close(true);
                  item.onSelect();
                }}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.shortcut && <kbd>{item.shortcut}</kbd>}
              </button>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

/** One checkbox list of a {@link FilterButton}; `excluded` values are unchecked. */
export interface FilterSection {
  title?: string;
  items: Array<{ value: string; label: string }>;
  excluded: readonly string[];
  onChange: (excluded: string[]) => void;
}

/**
 * Icon button with a popover of checkbox lists, each headed by a "Select all" checkbox (mixed while
 * only some items are checked; checking it checks all, unchecking it unchecks all). Pressed
 * while a present item is unchecked, disabled without any item. Esc, a click outside and focus
 * leaving close the popover.
 */
export function FilterButton({
  label,
  icon,
  sections,
  selectAllLabel,
}: {
  label: string;
  icon: ReactNode;
  sections: FilterSection[];
  selectAllLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();
  const pressed = sections.some((s) => s.items.some((i) => s.excluded.includes(i.value)));
  const empty = sections.every((s) => s.items.length === 0);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="ndv-menu-button"
      // Tab out; a click (relatedTarget null on non-focusable spots) is the pointerdown listener's.
      onBlur={(e) => {
        if (e.relatedTarget && !rootRef.current?.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        className="ndv-btn"
        aria-label={label}
        aria-pressed={pressed}
        aria-expanded={open}
        disabled={empty}
        aria-controls={open ? popoverId : undefined}
        data-tooltip={label}
        onClick={() => setOpen(!open)}
      >
        {icon}
      </button>
      {open && (
        <div
          id={popoverId}
          className="ndv-menu ndv-filter-menu"
          role="group"
          aria-label={label}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            // Keeps the viewer's own Esc handling (deselect) from running as well.
            e.stopPropagation();
            setOpen(false);
            rootRef.current?.querySelector<HTMLElement>("[aria-expanded]")?.focus();
          }}
        >
          {sections.map((section, i) => {
            const shown = section.items.filter((item) => !section.excluded.includes(item.value));
            const all = shown.length === section.items.length;
            return (
              <div key={section.title ?? i} className="ndv-filter-section">
                {section.title && <p className="ndv-panel-subtitle">{section.title}</p>}
                <label className="ndv-menu-item ndv-filter-all">
                  <input
                    type="checkbox"
                    checked={all}
                    ref={(el) => {
                      if (el) el.indeterminate = !all && shown.length > 0;
                    }}
                    // Checking (also from mixed) shows every item; unchecking hides every item.
                    onChange={() =>
                      section.onChange(all ? section.items.map((item) => item.value) : [])
                    }
                  />
                  <span>{selectAllLabel}</span>
                </label>
                {section.items.map((item) => {
                  const checked = !section.excluded.includes(item.value);
                  return (
                    <label key={item.value} className="ndv-menu-item">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          section.onChange(
                            checked
                              ? [...section.excluded, item.value]
                              : section.excluded.filter((v) => v !== item.value),
                          )
                        }
                      />
                      <span>{item.label}</span>
                    </label>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Modal dialog based on the native `<dialog>` element (focus trap and Esc built in). */
export function Dialog({
  title,
  open,
  onClose,
  children,
  footer,
  wide,
  closeButton = true,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** Shows the × in the header; off when a footer button already says "Close" or "Cancel". */
  closeButton?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const closeLabel = useContext(ViewerContext)?.t("close") ?? "Close";
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`ndv-dialog${wide ? " ndv-dialog-wide" : ""}`}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className="ndv-dialog-body">
          <header className="ndv-dialog-header">
            <h2 id={titleId}>{title}</h2>
            {closeButton && (
              <button type="button" className="ndv-btn" aria-label={closeLabel} onClick={onClose}>
                ×
              </button>
            )}
          </header>
          <div className="ndv-dialog-content">{children}</div>
          {footer && <footer className="ndv-dialog-footer">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

/** Labelled form row. */
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  const hintId = useId();
  // The hint sits outside the label so it describes the control instead of joining its name;
  // the wrapper is always there so a hint that comes and goes does not remount the control.
  return (
    <div className="ndv-field">
      <label className="ndv-field">
        <span className="ndv-field-label">{label}</span>
        {hint && isValidElement<{ "aria-describedby"?: string }>(children)
          ? cloneElement(children, { "aria-describedby": hintId })
          : children}
      </label>
      {hint && (
        <span id={hintId} className="ndv-field-hint">
          {hint}
        </span>
      )}
    </div>
  );
}

/** Group of mutually exclusive buttons. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  describedBy,
}: {
  label: string;
  value: T;
  /** `disabledReason` disables an option and is its tooltip; `tooltip` explains an enabled one. */
  options: Array<{
    value: T;
    label: string;
    icon?: ReactNode;
    tooltip?: string;
    disabledReason?: string;
  }>;
  onChange: (value: T) => void;
  /** Id of an element that explains the group. */
  describedBy?: string;
}) {
  return (
    <div
      className="ndv-segmented"
      role="radiogroup"
      aria-label={label}
      aria-describedby={describedBy}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          aria-label={o.icon ? o.label : undefined}
          data-tooltip={o.disabledReason ?? o.tooltip ?? (o.icon ? o.label : undefined)}
          disabled={o.disabledReason !== undefined}
          onClick={() => onChange(o.value)}
        >
          {o.icon ?? o.label}
        </button>
      ))}
    </div>
  );
}

/** Colours offered in every colour picker, a neutral palette. */
const SWATCHES = [
  "#E44234",
  "#F97316",
  "#FFC233",
  "#FFE14D",
  "#22C55E",
  "#14B8A6",
  "#25D2D1",
  "#3B82F6",
  "#2563EB",
  "#7C3AED",
  "#EC4899",
  "#1F2937",
  "#6B7280",
  "#FFFFFF",
];

/** Swatch grid plus a free colour input. */
export function ColorPicker({
  label,
  value,
  onChange,
  allowNone,
  noneLabel,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  allowNone?: boolean;
  noneLabel?: string;
}) {
  return (
    <div className="ndv-color" role="group" aria-label={label}>
      {allowNone && (
        <button
          type="button"
          className="ndv-swatch ndv-swatch-none"
          aria-label={noneLabel}
          aria-pressed={value === null}
          data-tooltip={noneLabel}
          onClick={() => onChange(null)}
        />
      )}
      {SWATCHES.map((c) => (
        <button
          key={c}
          type="button"
          className="ndv-swatch"
          style={{ background: c }}
          aria-label={c}
          aria-pressed={value?.toUpperCase() === c}
          data-tooltip={c}
          onClick={() => onChange(c)}
        />
      ))}
      <input
        type="color"
        aria-label={label}
        data-tooltip={label}
        value={value ?? "#000000"}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
      />
    </div>
  );
}

/** Range input with the current value shown next to it. */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
}) {
  return (
    <label className="ndv-slider">
      <span className="ndv-field-label">{label}</span>
      <span className="ndv-slider-row">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <output>{format ? format(value) : value}</output>
      </span>
    </label>
  );
}
