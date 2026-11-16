import { describe, expect, it } from "vitest";
import { XlsxRenderError, toXlsxRenderError } from "./errors";

describe("XlsxRenderError", () => {
  it("carries a code, name, message and cause", () => {
    const cause = new Error("inner");

    const error = new XlsxRenderError("too-large", "outer", { cause });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("XlsxRenderError");
    expect(error.code).toBe("too-large");
    expect(error.message).toBe("outer");
    expect(error.cause).toBe(cause);
  });
});

describe("toXlsxRenderError", () => {
  it("returns an existing XlsxRenderError unchanged", () => {
    const error = new XlsxRenderError("not-xlsx", "x");

    expect(toXlsxRenderError(error)).toBe(error);
  });

  it("wraps an Error as corrupt and keeps its message", () => {
    const cause = new Error("Missing xl/workbook.xml");

    const error = toXlsxRenderError(cause);

    expect(error.code).toBe("corrupt");
    expect(error.message).toContain("Missing xl/workbook.xml");
    expect(error.cause).toBe(cause);
  });

  it("wraps a non-Error value as corrupt", () => {
    expect(toXlsxRenderError("boom").message).toContain("boom");
  });
});
