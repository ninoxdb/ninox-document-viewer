import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
import { afterAll } from "vitest";
import { clearTrackedTimers, trackTimers } from "./pendingTimers";

trackTimers();
afterAll(clearTrackedTimers);
