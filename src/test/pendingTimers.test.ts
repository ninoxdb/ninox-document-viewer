import { describe, expect, it, vi } from "vitest";
import { clearTrackedTimers } from "./pendingTimers";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("tracked timers", () => {
  it("passes the arguments and runs a timer that was not cleared", async () => {
    const run = vi.fn();
    setTimeout(run, 5, "a", "b");
    await sleep(30);
    expect(run).toHaveBeenCalledWith("a", "b");
  });

  it("does not run a timer that is still pending when the file ends", async () => {
    const run = vi.fn();
    setTimeout(run, 20);
    clearTrackedTimers();
    await sleep(60);
    expect(run).not.toHaveBeenCalled();
  });

  it("keeps a timer that already ran out of the pending set", async () => {
    const run = vi.fn();
    setTimeout(run, 5);
    await sleep(30);
    clearTrackedTimers();
    expect(run).toHaveBeenCalledTimes(1);
  });
});
