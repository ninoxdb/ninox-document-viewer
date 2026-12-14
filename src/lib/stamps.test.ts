import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRESET_STAMPS, stampSubLabel, textStampSize } from "./stamps";

describe("PRESET_STAMPS", () => {
  it("has unique keys", () => {
    const keys = PRESET_STAMPS.map((s) => s.key);

    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("stampSubLabel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 22, 14, 5));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("joins the author and the localized date", () => {
    const date = new Date();
    const when = date.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });

    expect(stampSubLabel("A. User", date, "de-DE")).toBe(`A. User, ${when}`);
  });

  it("formats the date in the given locale", () => {
    const label = stampSubLabel("A. User", new Date(), "de-DE");

    expect(label).toBe("A. User, 22.10.26, 14:05");
  });

  it("trims whitespace around the author", () => {
    const date = new Date();
    const when = date.toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" });

    expect(stampSubLabel("  A. User  ", date, "en-US")).toBe(`A. User, ${when}`);
  });

  it("returns only the date for an empty author", () => {
    const date = new Date();
    const when = date.toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" });

    expect(stampSubLabel("", date, "en-US")).toBe(when);
  });

  it("returns only the date for a whitespace-only author", () => {
    const date = new Date();
    const when = date.toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" });

    expect(stampSubLabel("   ", date, "en-US")).toBe(when);
  });
});

describe("textStampSize", () => {
  it("grows the width with the label length", () => {
    expect(textStampSize("CONFIDENTIAL")).toEqual({ width: 12 * 13 + 30, height: 32 });
  });

  it("uses the minimum width of 90 for short labels", () => {
    expect(textStampSize("OK").width).toBe(90);
  });

  it("uses the minimum width for an empty label", () => {
    expect(textStampSize("")).toEqual({ width: 90, height: 32 });
  });

  it("is taller when a second line is shown", () => {
    expect(textStampSize("PAID", "A").height).toBe(44);
  });

  it("is wide enough for a long second line", () => {
    const sub = "Anna Berg (Ninox), 12/14/26, 8:12 PM";
    expect(textStampSize("PAID", sub).width).toBe(sub.length * 4.6 + 24);
  });
});
