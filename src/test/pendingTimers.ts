/**
 * docx-preview (`experimental: true`) starts a 500 ms timer after every render that reads the global
 * `document`. When a test file ends before it fires, jsdom is already gone and vitest reports
 * "ReferenceError: document is not defined" as an unhandled error. Timers are therefore cleared when a file ends.
 */
const pending = new Set<ReturnType<typeof setTimeout>>();

export function trackTimers(): void {
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => {
    const id = realSetTimeout(
      (...callArgs: unknown[]) => {
        pending.delete(id);
        if (typeof handler === "function") handler(...callArgs);
      },
      delay,
      ...args,
    );
    pending.add(id);
    return id;
  }) as unknown as typeof setTimeout;
}

export function clearTrackedTimers(): void {
  for (const id of pending) clearTimeout(id);
  pending.clear();
}
