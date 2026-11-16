import { describe, expect, it } from "vitest";
import { ExportError } from "./types";

describe("ExportError", () => {
  it("carries a code and message", () => {
    const error = new ExportError("PDFA_ENCRYPTION", "No.");
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ExportError");
    expect(error.code).toBe("PDFA_ENCRYPTION");
    expect(error.message).toBe("No.");
  });
});
