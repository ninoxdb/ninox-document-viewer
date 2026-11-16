import { describe, expect, it } from "vitest";
import {
  createHistory,
  HISTORY_LIMIT,
  pushHistory,
  redoHistory,
  undoHistory,
  type History,
} from "./history";

describe("createHistory", () => {
  it("starts with the given state and empty undo and redo stacks", () => {
    const state = { value: 1 };

    const history = createHistory(state);

    expect(history).toEqual({ past: [], present: state, future: [] });
    expect(history.present).toBe(state);
  });
});

describe("pushHistory", () => {
  it("moves the present into the past and makes the new state present", () => {
    const history = createHistory("a");

    const next = pushHistory(history, "b");

    expect(next).toEqual({ past: ["a"], present: "b", future: [] });
  });

  it("clears the redo stack", () => {
    const history: History<string> = { past: ["a"], present: "b", future: ["c", "d"] };

    const next = pushHistory(history, "e");

    expect(next.future).toEqual([]);
  });

  it("returns the same history when the new state is the present object", () => {
    const state = { value: 1 };
    const history = createHistory(state);

    const next = pushHistory(history, state);

    expect(next).toBe(history);
  });

  it("records an equal but distinct object as a new state", () => {
    const history = createHistory({ value: 1 });

    const next = pushHistory(history, { value: 1 });

    expect(next.past).toHaveLength(1);
  });

  it("keeps at most HISTORY_LIMIT undo steps, dropping the oldest", () => {
    let history = createHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 5; i++) history = pushHistory(history, i);

    expect(history.past).toHaveLength(HISTORY_LIMIT);
    expect(history.past[0]).toBe(5);
    expect(history.present).toBe(HISTORY_LIMIT + 5);
  });
});

describe("undoHistory", () => {
  it("restores the previous state and moves the present to the redo stack", () => {
    const history: History<string> = { past: ["a", "b"], present: "c", future: ["d"] };

    const undone = undoHistory(history);

    expect(undone).toEqual({ past: ["a"], present: "b", future: ["c", "d"] });
  });

  it("returns the same history when there is nothing to undo", () => {
    const history = createHistory("a");

    expect(undoHistory(history)).toBe(history);
  });
});

describe("redoHistory", () => {
  it("restores the next state and moves the present to the undo stack", () => {
    const history: History<string> = { past: ["a"], present: "b", future: ["c", "d"] };

    const redone = redoHistory(history);

    expect(redone).toEqual({ past: ["a", "b"], present: "c", future: ["d"] });
  });

  it("returns the same history when there is nothing to redo", () => {
    const history = createHistory("a");

    expect(redoHistory(history)).toBe(history);
  });

  it("reverses an undo", () => {
    const history = pushHistory(createHistory("a"), "b");

    const roundTrip = redoHistory(undoHistory(history));

    expect(roundTrip).toEqual(history);
  });
});
