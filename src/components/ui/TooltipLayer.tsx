import { useEffect, useId, useRef } from "react";
import { placeTooltip, tooltipDelay } from "../../lib/tooltip";

const TRIGGER = "[data-tooltip]";

/** A control's tooltip text; `data-tooltip-overflow` controls only show it while their text is cut off. */
function tooltipText(el: HTMLElement): string {
  const text = el.dataset.tooltip ?? "";
  if (el.dataset.tooltipOverflow !== undefined && el.scrollWidth <= el.clientWidth) return "";
  return text;
}

/**
 * Shows the tooltip of the control under the mouse or with keyboard focus, for every element
 * inside the viewer that has a `data-tooltip` attribute (plus `data-tooltip-shortcut` for a key
 * hint). One instance per viewer; the tooltip opens in the top layer, so it also shows above modal
 * dialogs. Touch input never opens tooltips.
 *
 * @param props.rootRef - The viewer's root element; events inside it are watched.
 */
export function TooltipLayer({ rootRef }: { rootRef: React.RefObject<HTMLElement | null> }) {
  const tipRef = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    const root = rootRef.current;
    const tip = tipRef.current;
    if (!root || !tip) return;
    // Browsers without the Popover API get a fixed-position element inside the viewer instead.
    const popover = typeof tip.showPopover === "function";
    if (!popover) tip.hidden = true;
    let anchor: HTMLElement | null = null;
    let visible = false;
    let described = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    let lastClosedAt: number | null = null;
    // A clicked control shows no tooltip again until the pointer has left it, like native titles.
    let suppressed: HTMLElement | null = null;

    const fill = (el: HTMLElement) => {
      const text = tooltipText(el);
      const shortcut = el.dataset.tooltipShortcut;
      const key = `${text}\n${shortcut ?? ""}`;
      if (tip.dataset.content === key) return;
      tip.dataset.content = key;
      const label = document.createElement("span");
      label.textContent = text;
      if (!shortcut) return tip.replaceChildren(label);
      const kbd = document.createElement("kbd");
      kbd.textContent = shortcut;
      tip.replaceChildren(label, kbd);
    };

    const hide = () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      if (visible) {
        lastClosedAt = performance.now();
        if (popover) tip.hidePopover();
        else tip.hidden = true;
      }
      if (anchor && described) anchor.removeAttribute("aria-describedby");
      anchor = null;
      visible = false;
      described = false;
    };

    // Follows the control while it moves (scrolling panels, layout changes) and closes the
    // tooltip once the control is gone.
    const follow = () => {
      if (!anchor?.isConnected || !tooltipText(anchor)) return hide();
      const box = anchor.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) return hide();
      fill(anchor);
      const place = placeTooltip(
        box,
        { width: tip.offsetWidth, height: tip.offsetHeight },
        { width: document.documentElement.clientWidth, height: window.innerHeight },
      );
      tip.style.left = `${place.left}px`;
      tip.style.top = `${place.top}px`;
      tip.dataset.side = place.side;
      frame = requestAnimationFrame(follow);
    };

    const show = () => {
      if (!anchor) return;
      fill(anchor);
      if (popover) tip.showPopover();
      else tip.hidden = false;
      visible = true;
      // Describe the control only when the tooltip adds something to its name (e.g. a shortcut).
      const name = anchor.getAttribute("aria-label") ?? anchor.textContent?.trim() ?? "";
      if (tip.textContent !== name && !anchor.hasAttribute("aria-describedby")) {
        anchor.setAttribute("aria-describedby", id);
        described = true;
      }
      follow();
    };

    const open = (el: HTMLElement, immediately: boolean) => {
      if (el === anchor) return;
      hide();
      if (!tooltipText(el)) return;
      anchor = el;
      const delay = immediately ? 0 : tooltipDelay(performance.now(), lastClosedAt);
      if (delay === 0) show();
      else timer = setTimeout(show, delay);
    };

    const triggerOf = (target: EventTarget | null): HTMLElement | null => {
      if (!(target instanceof Element)) return null;
      const el = target.closest<HTMLElement>(TRIGGER);
      return el && root.contains(el) ? el : null;
    };

    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const el = triggerOf(e.target);
      if (!el) return hide();
      if (el !== suppressed) open(el, false);
    };
    const onPointerOut = (e: PointerEvent) => {
      const left = (el: HTMLElement | null) =>
        el?.contains(e.target as Node) && !el.contains(e.relatedTarget as Node | null);
      if (left(suppressed)) suppressed = null;
      if (left(anchor)) hide();
    };
    const onPointerDown = (e: PointerEvent) => {
      suppressed = triggerOf(e.target);
      hide();
    };
    const onFocusIn = (e: FocusEvent) => {
      const el = triggerOf(e.target);
      // Only keyboard focus: a click focuses the control too, but must not reopen its tooltip.
      if (el && el.matches(":focus-visible")) open(el, true);
    };
    const onFocusOut = (e: FocusEvent) => {
      if (anchor?.contains(e.target as Node)) hide();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };

    root.addEventListener("pointerover", onPointerOver);
    root.addEventListener("pointerout", onPointerOut);
    root.addEventListener("pointerdown", onPointerDown, true);
    root.addEventListener("focusin", onFocusIn);
    root.addEventListener("focusout", onFocusOut);
    root.addEventListener("keydown", onKeyDown, true);
    root.addEventListener("wheel", hide, { passive: true });
    window.addEventListener("blur", hide);
    return () => {
      hide();
      root.removeEventListener("pointerover", onPointerOver);
      root.removeEventListener("pointerout", onPointerOut);
      root.removeEventListener("pointerdown", onPointerDown, true);
      root.removeEventListener("focusin", onFocusIn);
      root.removeEventListener("focusout", onFocusOut);
      root.removeEventListener("keydown", onKeyDown, true);
      root.removeEventListener("wheel", hide);
      window.removeEventListener("blur", hide);
    };
  }, [rootRef, id]);

  // React 18's types lack `popover`; React passes the attribute to the DOM unchanged.
  const popover = { popover: "manual" };
  return <div ref={tipRef} id={id} className="nxdv-tooltip" role="tooltip" {...popover} />;
}
