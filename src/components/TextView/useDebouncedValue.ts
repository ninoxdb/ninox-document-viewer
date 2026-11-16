import { useEffect, useState } from "react";

/** Delay of the Markdown and HTML preview after the last edit, in milliseconds. */
export const PREVIEW_DEBOUNCE_MS = 300;

/**
 * Trailing debounce: returns `value` once it has not changed for `delayMs`; every change restarts
 * the wait. While disabled it returns `value` live and runs no timer, so enabling it (e.g. showing
 * a preview) starts from the current value without a wait.
 *
 * @param value - The live value; compared with `!==`, so pass a primitive.
 * @param delayMs - Quiet time before the returned value follows.
 * @param enabled - When false, `value` is returned live.
 * @returns The debounced value.
 * @example
 * const shown = useDebouncedValue(text, PREVIEW_DEBOUNCE_MS, previewVisible);
 */
export function useDebouncedValue<T>(value: T, delayMs: number, enabled: boolean): T {
  const [debounced, setDebounced] = useState(value);
  // Kept in step during render while disabled, so enabling never shows a stale value.
  if (!enabled && debounced !== value) setDebounced(value);

  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs, enabled]);

  return enabled ? debounced : value;
}
