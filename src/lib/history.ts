/** Undo/redo stacks over immutable snapshots. */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
}

/** Maximum number of undo steps kept in memory. */
export const HISTORY_LIMIT = 100;

/**
 * Starts a history with a single state.
 *
 * @param present - The initial state.
 * @returns A history without undo or redo steps.
 */
export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

/**
 * Records a new state. Clears the redo stack.
 *
 * @param history - Current history.
 * @param next - The new state; recording the same object is a no-op.
 * @returns The updated history.
 */
export function pushHistory<T>(history: History<T>, next: T): History<T> {
  if (next === history.present) return history;
  const past = [...history.past, history.present];
  return { past: past.slice(-HISTORY_LIMIT), present: next, future: [] };
}

/**
 * Steps back one state.
 *
 * @param history - Current history.
 * @returns The history after undo, unchanged when there is nothing to undo.
 */
export function undoHistory<T>(history: History<T>): History<T> {
  if (history.past.length === 0) return history;
  return {
    past: history.past.slice(0, -1),
    present: history.past[history.past.length - 1],
    future: [history.present, ...history.future],
  };
}

/**
 * Steps forward one state.
 *
 * @param history - Current history.
 * @returns The history after redo, unchanged when there is nothing to redo.
 */
export function redoHistory<T>(history: History<T>): History<T> {
  if (history.future.length === 0) return history;
  return {
    past: [...history.past, history.present],
    present: history.future[0],
    future: history.future.slice(1),
  };
}
