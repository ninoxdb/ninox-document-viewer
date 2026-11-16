import { describe, expect, it } from "vitest";
import { DocxExportError, DocxRenderError, toDocxExportError, toDocxRenderError } from "./errors";

describe("DocxRenderError", () => {
  it("carries a code, name, message and cause", () => {
    const cause = new Error("inner");

    const error = new DocxRenderError("not-docx", "outer", { cause });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("DocxRenderError");
    expect(error.code).toBe("not-docx");
    expect(error.message).toBe("outer");
    expect(error.cause).toBe(cause);
  });
});

describe("DocxExportError", () => {
  it("carries a code and name", () => {
    const error = new DocxExportError("no-pages", "nothing");

    expect(error.name).toBe("DocxExportError");
    expect(error.code).toBe("no-pages");
  });
});

describe("toDocxRenderError", () => {
  it("returns an existing DocxRenderError unchanged", () => {
    const error = new DocxRenderError("encrypted-or-legacy", "x");

    expect(toDocxRenderError(error)).toBe(error);
  });

  it("wraps an Error as corrupt and keeps its message", () => {
    const cause = new Error("end of central directory not found");

    const error = toDocxRenderError(cause);

    expect(error.code).toBe("corrupt");
    expect(error.message).toContain("end of central directory not found");
    expect(error.cause).toBe(cause);
  });

  it("wraps non-Error values", () => {
    expect(toDocxRenderError("boom").message).toContain("boom");
  });
});

describe("toDocxExportError", () => {
  it("returns an existing DocxExportError unchanged", () => {
    const error = new DocxExportError("image-load-failed", "x");

    expect(toDocxExportError(error)).toBe(error);
  });

  it("maps a SecurityError to canvas-tainted", () => {
    const cause = new DOMException("tainted", "SecurityError");

    const error = toDocxExportError(cause);

    expect(error.code).toBe("canvas-tainted");
    expect(error.cause).toBe(cause);
  });

  it("maps other DOMExceptions and values to canvas-failed", () => {
    expect(toDocxExportError(new DOMException("oom", "InvalidStateError")).code).toBe(
      "canvas-failed",
    );
    expect(toDocxExportError(42).message).toContain("42");
  });
});
