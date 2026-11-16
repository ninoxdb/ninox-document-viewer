/** How long the pointer has to rest on a control before its tooltip opens. */
export const OPEN_DELAY_MS = 500;

/** After a tooltip closes, the next one opens without delay for this long (moving along a toolbar). */
export const WARM_WINDOW_MS = 400;

// Distance between the control and its tooltip, and the minimum distance to the window edge.
const GAP = 6;
const MARGIN = 8;

/** A box in viewport pixels, as returned by `getBoundingClientRect()`. */
export interface TooltipRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where a tooltip goes, in viewport pixels. */
export interface TooltipPlacement {
  left: number;
  top: number;
  side: "below" | "above";
}

/**
 * Positions a tooltip next to its control.
 *
 * @param anchor - The control's box.
 * @param tip - The tooltip's size.
 * @param viewport - The window's size.
 * @returns Below the control and centred on it, above it when there is not enough room below,
 *   always kept inside the window.
 * @example
 * placeTooltip({ left: 450, top: 100, width: 40, height: 30 }, { width: 100, height: 24 },
 *   { width: 1000, height: 800 }); // { left: 420, top: 136, side: "below" }
 */
export function placeTooltip(
  anchor: TooltipRect,
  tip: { width: number; height: number },
  viewport: { width: number; height: number },
): TooltipPlacement {
  const bottom = anchor.top + anchor.height;
  const roomBelow = viewport.height - bottom;
  const fitsBelow = roomBelow >= GAP + tip.height + MARGIN;
  const fitsAbove = anchor.top >= GAP + tip.height + MARGIN;
  const side = fitsBelow || (!fitsAbove && roomBelow >= anchor.top) ? "below" : "above";
  const top = side === "below" ? bottom + GAP : anchor.top - GAP - tip.height;
  const left = anchor.left + anchor.width / 2 - tip.width / 2;
  return {
    left: Math.max(MARGIN, Math.min(left, viewport.width - tip.width - MARGIN)),
    top: Math.max(MARGIN, Math.min(top, viewport.height - tip.height - MARGIN)),
    side,
  };
}

/**
 * How long to wait before opening a tooltip.
 *
 * @param now - Current time in milliseconds.
 * @param lastClosedAt - When the previous tooltip closed, or `null` if none was shown yet.
 * @returns `0` within {@link WARM_WINDOW_MS} of the last tooltip, otherwise {@link OPEN_DELAY_MS}.
 */
export function tooltipDelay(now: number, lastClosedAt: number | null): number {
  return lastClosedAt !== null && now - lastClosedAt < WARM_WINDOW_MS ? 0 : OPEN_DELAY_MS;
}
