import { describe, expect, it } from "vitest";
import { PptxRenderError, toPptxRenderError } from "./errors";

describe("PptxRenderError", () => {
  it("carries a code, name, message and cause", () => {
    const cause = new Error("inner");

    const error = new PptxRenderError("not-pptx", "outer", { cause });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("PptxRenderError");
    expect(error.code).toBe("not-pptx");
    expect(error.message).toBe("outer");
    expect(error.cause).toBe(cause);
  });
});

describe("toPptxRenderError", () => {
  it("returns an existing PptxRenderError unchanged", () => {
    const error = new PptxRenderError("encrypted-or-legacy", "x");

    expect(toPptxRenderError(error)).toBe(error);
  });

  it("wraps an Error as corrupt and keeps its message", () => {
    const cause = new Error("Missing ppt/presentation.xml");

    const error = toPptxRenderError(cause);

    expect(error.code).toBe("corrupt");
    expect(error.message).toContain("Missing ppt/presentation.xml");
    expect(error.cause).toBe(cause);
  });

  it("wraps a non-Error value as corrupt", () => {
    expect(toPptxRenderError("boom").message).toContain("boom");
  });
});
