/** spec html-live-preview B4, AC6: trailing debounce of the preview input. */
import { act, renderHook } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PREVIEW_DEBOUNCE_MS, useDebouncedValue } from "./useDebouncedValue";

interface Props {
  value: string;
  enabled: boolean;
}

/** Renders the hook and records the value of every committed render (discarded passes are invisible). */
function renderDebounced(initial: Props) {
  const returned: string[] = [];
  const hook = renderHook(
    ({ value, enabled }: Props) => {
      const debounced = useDebouncedValue(value, PREVIEW_DEBOUNCE_MS, enabled);
      useEffect(() => {
        returned.push(debounced);
      });
      return debounced;
    },
    { initialProps: initial },
  );
  return { ...hook, returned };
}

const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

/** Consecutive duplicates removed: the sequence of values the caller saw change to. */
const changes = (values: string[]) => values.filter((v, i) => i === 0 || v !== values[i - 1]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useDebouncedValue", () => {
  it("waits 300 ms", () => {
    expect(PREVIEW_DEBOUNCE_MS).toBe(300);
  });

  it("returns the first value immediately", () => {
    const { result } = renderDebounced({ value: "a", enabled: true });

    expect(result.current).toBe("a");
  });

  it("follows one change after 300 ms, not at 299 ms", () => {
    const { result, rerender } = renderDebounced({ value: "a", enabled: true });

    rerender({ value: "b", enabled: true });
    advance(299);
    expect(result.current).toBe("a");

    advance(1);
    expect(result.current).toBe("b");
  });

  it("restarts the wait on every change and then updates once with the last value", () => {
    const { result, rerender, returned } = renderDebounced({ value: "a", enabled: true });

    for (const value of ["b", "c", "d", "e"]) {
      rerender({ value, enabled: true });
      advance(200);
      expect(result.current).toBe("a");
    }
    rerender({ value: "f", enabled: true });
    advance(299);
    expect(result.current).toBe("a");
    advance(1);
    advance(1000);

    expect(result.current).toBe("f");
    expect(changes(returned)).toEqual(["a", "f"]);
  });

  it("returns the live value without a timer when disabled", () => {
    const { result, rerender } = renderDebounced({ value: "a", enabled: false });

    rerender({ value: "b", enabled: false });

    expect(result.current).toBe("b");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("returns the live value throughout after being enabled", () => {
    const { result, rerender, returned } = renderDebounced({ value: "a", enabled: false });
    rerender({ value: "b", enabled: false });

    rerender({ value: "b", enabled: true });
    expect(result.current).toBe("b");
    rerender({ value: "b", enabled: true });
    advance(PREVIEW_DEBOUNCE_MS);

    expect(result.current).toBe("b");
    expect(changes(returned)).toEqual(["a", "b"]);
  });

  it("leaves no timer after unmount", () => {
    const { rerender, unmount } = renderDebounced({ value: "a", enabled: true });
    rerender({ value: "b", enabled: true });
    // Fixture check: the change is waiting on a timer.
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears the pending timer and returns the live value when disabled", () => {
    const { result, rerender } = renderDebounced({ value: "a", enabled: true });
    rerender({ value: "b", enabled: true });
    // Fixture check: the change is waiting on a timer.
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    rerender({ value: "b", enabled: false });

    expect(vi.getTimerCount()).toBe(0);
    expect(result.current).toBe("b");
  });
});
